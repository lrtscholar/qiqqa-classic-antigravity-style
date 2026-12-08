//! LAN pairing and sync, plus cloud-folder op-log sync.

use super::*;

#[tauri::command]
pub(crate) fn start_lan_sync_listener(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    library_id: String,
    bind_addr: String,
) -> Result<String, String> {
    if state.lan_listener_active.swap(true, Ordering::SeqCst) {
        let code = state
            .lan_pairing_code
            .lock()
            .map_err(|e| e.to_string())?
            .clone();
        return Ok(format!(
            "Already listening on {bind_addr}. Pairing code: {code}"
        ));
    }
    // Peers must type this one-time code; without it they receive nothing.
    let pairing_code = folio_sync::new_pairing_code();
    *state.lan_pairing_code.lock().map_err(|e| e.to_string())? = pairing_code.clone();
    let code_for_thread = pairing_code.clone();
    let listener = match std::net::TcpListener::bind(&bind_addr) {
        Ok(l) => l,
        Err(e) => {
            state.lan_listener_active.store(false, Ordering::SeqCst);
            return Err(format!(
                "Failed to bind LAN P2P listener on {bind_addr}: {e}"
            ));
        }
    };
    let actual_addr = listener
        .local_addr()
        .map(|a| a.to_string())
        .unwrap_or_else(|_| bind_addr.clone());
    let active_flag = Arc::clone(&state.lan_listener_active);
    let handle = app.clone();
    let (local_device, sources) = {
        let eng = state.engine.lock().map_err(|e| e.to_string())?;
        (eng.lan_device_id(), eng.lan_serve_sources())
    };

    let _ = std::thread::Builder::new()
        .name("folio-lan-sync".into())
        .spawn(move || {
            let _ = listener.set_nonblocking(true);
            let mut failed_attempts = 0u32;
            let mut stop_reason = "Stopped.".to_string();
            while active_flag.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((mut stream, _peer)) => {
                        let _ = stream.set_nonblocking(false);
                        // The handshake runs without the engine lock and with timeouts, so a
                        // silent or hostile peer cannot stall the app.
                        match folio_app::lan_server_handshake(
                            &mut stream,
                            &library_id,
                            &code_for_thread,
                            &local_device,
                        ) {
                            Ok(hello) => {
                                // Serving reads append-only files, so it needs no engine lock and
                                // a slow peer cannot freeze the app.
                                let synced_peer = sources.serve(stream, hello).ok();
                                stop_reason = match synced_peer {
                                    Some(peer_id) => {
                                        let _ = handle.emit("folio://lan-peer-synced", &peer_id);
                                        format!(
                                            "Stopped after one sync with {peer_id}; the pairing code is used up."
                                        )
                                    }
                                    None => "Stopped: the paired device connected but the sync failed."
                                        .to_string(),
                                };
                                // The pairing code is single-use: stop after one paired session.
                                break;
                            }
                            // Port scans, dropped and silent connections are not pairing attempts.
                            Err(e) if !folio_app::is_pairing_refusal(&e) => {}
                            Err(_) => {
                                failed_attempts += 1;
                                if failed_attempts >= 5 {
                                    stop_reason =
                                        "Stopped after 5 failed pairing attempts.".to_string();
                                    break;
                                }
                            }
                        }
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(Duration::from_millis(180));
                    }
                    Err(e) => {
                        stop_reason = format!("Stopped: the network listener failed ({e}).");
                        break;
                    }
                }
            }
            let was_active = active_flag.swap(false, Ordering::SeqCst);
            // A user-requested stop is already reported by stop_lan_sync_listener.
            if was_active {
                let _ = handle.emit("folio://lan-listener-stopped", stop_reason);
            }
        });

    Ok(format!(
        "Listening for LAN peers on {actual_addr}. Pairing code: {pairing_code}. It works for one sync; the listener then stops. Traffic is encrypted once the code is checked."
    ))
}

#[tauri::command]
pub(crate) fn stop_lan_sync_listener(state: State<'_, AppState>) -> Result<String, String> {
    let was_active = state.lan_listener_active.swap(false, Ordering::SeqCst);
    state
        .lan_pairing_code
        .lock()
        .map_err(|e| e.to_string())?
        .clear();
    Ok(if was_active {
        "LAN listener stopped".into()
    } else {
        "LAN listener was not running".into()
    })
}

#[tauri::command]
pub(crate) fn sync_with_lan_peer_addr(
    state: State<'_, AppState>,
    library_id: String,
    peer_addr: String,
    pairing_code: String,
) -> Result<folio_sync::LanSyncSummary, String> {
    let addr: std::net::SocketAddr = peer_addr
        .parse()
        .map_err(|e: std::net::AddrParseError| format!("Invalid IP:port ({e})"))?;
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine
        .sync_with_lan_peer(addr, &library_id, &pairing_code, &[])
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn sync_cloud_folder_ops(
    state: State<'_, AppState>,
) -> Result<folio_sync::SyncReport, String> {
    let mut engine = state.engine.lock().map_err(|e| e.to_string())?;
    engine.sync_replay_ops().map_err(|e| e.to_string())
}
