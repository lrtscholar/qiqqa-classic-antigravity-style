//! LAN pairing security: SPAKE2 transcript and proofs, X25519 session keys, ChaCha20-Poly1305 encrypted frames, socket deadlines and the listener handshake.

use super::*;

pub(crate) fn write_framed_msg<W: Write>(w: &mut W, msg: &LanSyncMessage) -> Result<()> {
    let payload = serde_json::to_vec(msg)?;
    let len = payload.len() as u32;
    w.write_all(&len.to_le_bytes())?;
    w.write_all(&payload)?;
    w.flush()?;
    Ok(())
}

/// How long one read or write may stall before a LAN session is dropped.
pub(crate) const LAN_IO_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);
/// Whole-handshake limit, so a peer that trickles bytes cannot hold the listener.
pub(crate) const LAN_HANDSHAKE_LIMIT: std::time::Duration = std::time::Duration::from_secs(20);
/// Whole-session limit once the handshake has passed.
pub(crate) const LAN_SESSION_LIMIT: std::time::Duration = std::time::Duration::from_secs(120);
/// Largest frame accepted before the peer has proved the pairing code.
pub(crate) const LAN_HANDSHAKE_FRAME_LIMIT: usize = 64 * 1024;
/// Largest frame accepted after the handshake.
pub(crate) const LAN_DATA_FRAME_LIMIT: usize = 64 * 1024 * 1024;
/// Most watermarks (device logs) a peer may list in its Hello.
pub(crate) const LAN_MAX_WATERMARKS: usize = 1_000;
/// Target size of one `OpDelta` chunk. JSON spells each byte as up to four characters, so
/// this keeps a chunk well under `LAN_DATA_FRAME_LIMIT`.
pub(crate) const LAN_OP_CHUNK_TARGET: usize = 12 * 1024 * 1024;

pub(crate) fn set_lan_timeouts(stream: &std::net::TcpStream) -> Result<()> {
    stream.set_read_timeout(Some(LAN_IO_TIMEOUT))?;
    stream.set_write_timeout(Some(LAN_IO_TIMEOUT))?;
    Ok(())
}

/// Socket reads and writes that fail once `deadline` has passed, whatever the per-call
/// timeout. Without it a peer that sends one byte every few seconds never times out.
pub(crate) struct DeadlineIo<'a> {
    pub(crate) stream: &'a std::net::TcpStream,
    pub(crate) deadline: std::time::Instant,
}

impl<'a> DeadlineIo<'a> {
    pub(crate) fn new(stream: &'a std::net::TcpStream, limit: std::time::Duration) -> Self {
        Self {
            stream,
            deadline: std::time::Instant::now() + limit,
        }
    }

    fn time_left(&self) -> std::io::Result<std::time::Duration> {
        let left = self
            .deadline
            .saturating_duration_since(std::time::Instant::now());
        if left.is_zero() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::TimedOut,
                "LAN session took too long and was closed",
            ));
        }
        Ok(left.min(LAN_IO_TIMEOUT))
    }
}

impl Read for DeadlineIo<'_> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        self.stream.set_read_timeout(Some(self.time_left()?))?;
        (&mut &*self.stream).read(buf)
    }
}

impl Write for DeadlineIo<'_> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.stream.set_write_timeout(Some(self.time_left()?))?;
        (&mut &*self.stream).write(buf)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        (&mut &*self.stream).flush()
    }
}

pub(crate) fn proofs_equal(a: &str, b: &str) -> bool {
    match (blake3::Hash::from_hex(a), blake3::Hash::from_hex(b)) {
        // blake3::Hash equality is constant-time.
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

/// What both sides of one LAN session agree on before any library data moves.
pub(crate) struct Transcript<'a> {
    /// Key both sides got from SPAKE2 with the pairing code. It matches only when both typed
    /// the same code, and the messages on the wire give no way to test a guess offline.
    pub(crate) pake_key: [u8; 32],
    pub(crate) nonce: &'a str,
    pub(crate) library_id: &'a str,
    pub(crate) listener_key: &'a str,
    pub(crate) puller_key: &'a str,
    pub(crate) listener_spake: &'a str,
    pub(crate) puller_spake: &'a str,
}

pub(crate) const SPAKE_PULLER: &[u8] = b"folio-studio lan puller";
pub(crate) const SPAKE_LISTENER: &[u8] = b"folio-studio lan listener";

pub(crate) fn spake_password(code: &str) -> spake2::Password {
    let normalized = code.trim().to_uppercase().replace([' ', '-'], "");
    spake2::Password::new(normalized.as_bytes())
}

pub(crate) fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub(crate) fn from_hex(s: &str) -> Option<Vec<u8>> {
    if !s.len().is_multiple_of(2) || s.len() > 256 {
        return None;
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok())
        .collect()
}

/// Finishes SPAKE2 with the peer's hex message. A malformed message is refused; a message
/// made with a different code still finishes, but yields a key whose proofs will not match.
pub(crate) fn finish_spake(
    state: spake2::Spake2<spake2::Ed25519Group>,
    their_hex: &str,
) -> Result<[u8; 32]> {
    let theirs = from_hex(their_hex).ok_or_else(|| invalid("LAN peer sent no pairing message"))?;
    let key = state
        .finish(&theirs)
        .map_err(|_| invalid("LAN peer sent a malformed pairing message"))?;
    Ok(blake3::derive_key("folio-studio lan pairing v4", &key))
}

impl Transcript<'_> {
    fn parts(&self) -> [&str; 6] {
        [
            self.nonce,
            self.library_id,
            self.listener_key,
            self.puller_key,
            self.listener_spake,
            self.puller_spake,
        ]
    }

    /// Proof that `device_id`, acting as `role`, holds the SPAKE2 key, and so typed the same
    /// pairing code. It covers the nonce and every key on the wire, so it cannot be replayed
    /// into another session, and a relay that swaps keys cannot reuse it.
    pub(crate) fn proof(&self, role: &str, device_id: &str) -> String {
        let mut h = blake3::Hasher::new_keyed(&self.pake_key);
        for part in [role, device_id].into_iter().chain(self.parts()) {
            h.update(&(part.len() as u64).to_le_bytes());
            h.update(part.as_bytes());
        }
        h.finalize().to_hex().to_string()
    }

    /// Per-direction ChaCha20-Poly1305 keys from the X25519 shared secret, the SPAKE2 key and
    /// the transcript: (listener to puller, puller to listener).
    pub(crate) fn session_keys(&self, shared: &[u8; 32]) -> ([u8; 32], [u8; 32]) {
        let derive = |dir: &str| {
            let mut h =
                blake3::Hasher::new_derive_key(&format!("folio-studio lan session v4 {dir}"));
            h.update(shared);
            h.update(&self.pake_key);
            for part in self.parts() {
                h.update(&(part.len() as u64).to_le_bytes());
                h.update(part.as_bytes());
            }
            *h.finalize().as_bytes()
        };
        (derive("listener-to-puller"), derive("puller-to-listener"))
    }
}

/// A fresh one-time X25519 key pair: (secret, public key as hex).
pub(crate) fn new_ephemeral_key() -> ([u8; 32], String) {
    let mut secret = [0u8; 32];
    getrandom::fill(&mut secret).expect("OS random source unavailable");
    let public = x25519_dalek::x25519(secret, x25519_dalek::X25519_BASEPOINT_BYTES);
    (secret, blake3::Hash::from(public).to_hex().to_string())
}

/// X25519 with a peer's hex public key. Refuses malformed keys and low-order points (an
/// all-zero shared secret), which would let a relay fix the session key.
pub(crate) fn shared_secret(secret: [u8; 32], their_hex: &str) -> Result<[u8; 32]> {
    let their = blake3::Hash::from_hex(their_hex)
        .map_err(|_| denied("LAN peer sent no valid session key"))?;
    let shared = x25519_dalek::x25519(secret, *their.as_bytes());
    if shared.iter().all(|b| *b == 0) {
        return Err(denied("LAN peer sent a weak session key"));
    }
    Ok(shared)
}

/// Encrypted, authenticated frames after the handshake. Each direction has its own key and
/// a message counter as nonce, so a frame that is changed, dropped, reordered or replayed
/// fails authentication.
pub(crate) struct SecureChannel<'a> {
    pub(crate) io: DeadlineIo<'a>,
    pub(crate) send: ChaCha20Poly1305,
    pub(crate) recv: ChaCha20Poly1305,
    pub(crate) sent: u64,
    pub(crate) received: u64,
}

pub(crate) fn counter_nonce(counter: u64) -> Nonce {
    let mut n = [0u8; 12];
    n[4..].copy_from_slice(&counter.to_le_bytes());
    Nonce::from(n)
}

impl<'a> SecureChannel<'a> {
    pub(crate) fn new(io: DeadlineIo<'a>, send_key: &[u8; 32], recv_key: &[u8; 32]) -> Self {
        Self {
            io,
            send: ChaCha20Poly1305::new(&(*send_key).into()),
            recv: ChaCha20Poly1305::new(&(*recv_key).into()),
            sent: 0,
            received: 0,
        }
    }

    pub(crate) fn send(&mut self, msg: &LanSyncMessage) -> Result<()> {
        let plain = serde_json::to_vec(msg)?;
        let sealed = self
            .send
            .encrypt(&counter_nonce(self.sent), plain.as_slice())
            .map_err(|_| invalid("could not encrypt a LAN frame"))?;
        self.sent += 1;
        let len = u32::try_from(sealed.len()).map_err(|_| invalid("LAN frame too large"))?;
        self.io.write_all(&len.to_le_bytes())?;
        self.io.write_all(&sealed)?;
        self.io.flush()?;
        Ok(())
    }

    pub(crate) fn recv(&mut self, limit: usize) -> Result<LanSyncMessage> {
        let sealed = read_raw_frame(&mut self.io, limit + 16)?;
        let plain = self
            .recv
            .decrypt(&counter_nonce(self.received), sealed.as_slice())
            .map_err(|_| invalid("a LAN frame failed authentication"))?;
        self.received += 1;
        Ok(serde_json::from_slice(&plain)?)
    }
}

/// Reads one length-prefixed JSON frame of at most `limit` bytes. Memory grows with the bytes
/// that actually arrive, so a peer cannot make us allocate by claiming a large length.
pub(crate) fn read_framed_msg<R: Read>(r: &mut R, limit: usize) -> Result<LanSyncMessage> {
    Ok(serde_json::from_slice(&read_raw_frame(r, limit)?)?)
}

pub(crate) fn read_raw_frame<R: Read>(r: &mut R, limit: usize) -> Result<Vec<u8>> {
    let mut len_buf = [0u8; 4];
    r.read_exact(&mut len_buf)?;
    let len = u32::from_le_bytes(len_buf) as usize;
    if len > limit {
        return Err(invalid(&format!(
            "LAN sync frame of {len} bytes exceeds the {limit}-byte limit"
        )));
    }
    let mut payload = Vec::with_capacity(len.min(64 * 1024));
    r.take(len as u64).read_to_end(&mut payload)?;
    if payload.len() != len {
        return Err(SyncError::Io(std::io::Error::new(
            std::io::ErrorKind::UnexpectedEof,
            "LAN peer closed the connection mid-frame",
        )));
    }
    Ok(payload)
}

/// A LAN peer that has proved it knows the pairing code, with the session's keys.
pub struct LanPeerHello {
    pub remote_device_id: String,
    pub watermarks: Vec<(String, u64)>,
    /// Extension-log offsets; `None` when the puller predates extension logs.
    pub ext_watermarks: Option<Vec<(String, u64)>>,
    pub(crate) send_key: [u8; 32],
    pub(crate) recv_key: [u8; 32],
}

impl std::fmt::Debug for LanPeerHello {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LanPeerHello")
            .field("remote_device_id", &self.remote_device_id)
            .field("watermarks", &self.watermarks)
            .finish_non_exhaustive()
    }
}

/// Listener side of the pairing handshake. Run it before taking any app-wide lock: it only
/// touches the socket, has per-frame timeouts and an overall deadline, reads at most 1 MB,
/// and sends nothing from the library.
pub fn lan_server_handshake(
    stream: &mut std::net::TcpStream,
    library_id: &str,
    pairing_code: &str,
    local_device_id: &str,
) -> Result<LanPeerHello> {
    handshake_within(
        stream,
        library_id,
        pairing_code,
        local_device_id,
        LAN_HANDSHAKE_LIMIT,
    )
}

pub(crate) fn handshake_within(
    stream: &mut std::net::TcpStream,
    library_id: &str,
    pairing_code: &str,
    local_device_id: &str,
    limit: std::time::Duration,
) -> Result<LanPeerHello> {
    set_lan_timeouts(stream)?;
    let mut io = DeadlineIo::new(stream, limit);
    let nonce = new_nonce();
    let (secret, listener_key) = new_ephemeral_key();
    let (spake, listener_spake) = spake2::Spake2::<spake2::Ed25519Group>::start_b(
        &spake_password(pairing_code),
        &spake2::Identity::new(SPAKE_PULLER),
        &spake2::Identity::new(SPAKE_LISTENER),
    );
    let listener_spake = to_hex(&listener_spake);
    write_framed_msg(
        &mut io,
        &LanSyncMessage::Challenge {
            nonce: nonce.clone(),
            key: listener_key.clone(),
            spake: listener_spake.clone(),
        },
    )?;
    let (remote_dev, peer_watermarks, peer_ext, (to_puller, to_listener), listener_proof) =
        match read_framed_msg(&mut io, LAN_HANDSHAKE_FRAME_LIMIT)? {
            LanSyncMessage::Hello {
                library_id: peer_library,
                device_id,
                watermarks,
                proof,
                key: puller_key,
                spake: puller_spake,
                ext_watermarks,
            } => {
                // Shape checks come first and say nothing about the code.
                if !is_valid_device_id(&device_id)
                    || watermarks.len() > LAN_MAX_WATERMARKS
                    || ext_watermarks
                        .as_ref()
                        .is_some_and(|w| w.len() > LAN_MAX_WATERMARKS)
                {
                    return Err(invalid("LAN peer sent a malformed Hello"));
                }
                if peer_library != library_id {
                    return Err(denied("LAN peer asked for a different library"));
                }
                let transcript = Transcript {
                    pake_key: finish_spake(spake, &puller_spake)?,
                    nonce: &nonce,
                    library_id,
                    listener_key: &listener_key,
                    puller_key: &puller_key,
                    listener_spake: &listener_spake,
                    puller_spake: &puller_spake,
                };
                if !proofs_equal(&proof, &transcript.proof("puller", &device_id)) {
                    return Err(denied("LAN peer did not give the right pairing code"));
                }
                let shared = shared_secret(secret, &puller_key)?;
                (
                    device_id,
                    watermarks,
                    ext_watermarks,
                    transcript.session_keys(&shared),
                    transcript.proof("listener", local_device_id),
                )
            }
            _ => return Err(invalid("expected Hello frame")),
        };
    // Prove the code back, so the pulling device knows it is not talking to an impostor.
    write_framed_msg(
        &mut io,
        &LanSyncMessage::Hello {
            library_id: library_id.to_string(),
            device_id: local_device_id.to_string(),
            watermarks: Vec::new(),
            proof: listener_proof,
            key: String::new(),
            spake: String::new(),
            ext_watermarks: None,
        },
    )?;
    Ok(LanPeerHello {
        remote_device_id: remote_dev,
        watermarks: peer_watermarks,
        ext_watermarks: peer_ext,
        send_key: to_puller,
        recv_key: to_listener,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_round_trips_and_rejects_odd_long_or_non_hex_input() {
        let bytes = [0u8, 1, 0xab, 0xff];
        assert_eq!(to_hex(&bytes), "0001abff");
        assert_eq!(from_hex("0001abff").unwrap(), bytes);
        assert_eq!(from_hex("0001ABFF").unwrap(), bytes);
        assert!(from_hex("abc").is_none());
        assert!(from_hex("zz").is_none());
        assert!(from_hex(&"00".repeat(129)).is_none());
        assert_eq!(from_hex("").unwrap(), Vec::<u8>::new());
    }

    #[test]
    fn proofs_compare_as_blake3_hashes_and_refuse_malformed_ones() {
        let a = blake3::hash(b"a").to_hex().to_string();
        let b = blake3::hash(b"b").to_hex().to_string();
        assert!(proofs_equal(&a, &a));
        assert!(proofs_equal(&a, &a.to_uppercase()));
        assert!(!proofs_equal(&a, &b));
        assert!(!proofs_equal("not hex", "not hex"));
    }

    #[test]
    fn counter_nonces_are_unique_per_counter() {
        assert_ne!(counter_nonce(0), counter_nonce(1));
        assert_eq!(counter_nonce(7), counter_nonce(7));
        assert_eq!(&counter_nonce(1)[..4], &[0, 0, 0, 0]);
    }
}
