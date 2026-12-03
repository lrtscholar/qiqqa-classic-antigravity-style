//! Clean-sheet pure-Rust reader for Microsoft's `[MS-NRBF]` (.NET Remoting Binary Format)
//! stream used by Classic Qiqqa `.brain` Brainstorm files and pre-v79 `BinaryFormatter`
//! `DictionaryBasedObject` metadata/annotation blobs.
//!
//! Zero `unsafe` code, zero external .NET dependencies.

use std::collections::HashMap;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum NrbfError {
    #[error("unexpected EOF at offset {0}")]
    Eof(usize),
    #[error("invalid MS-NRBF record type {record_type} at offset {offset}")]
    InvalidRecordType { record_type: u8, offset: usize },
    #[error("invalid primitive type code {0}")]
    InvalidPrimitive(u8),
    #[error("invalid utf-8 string in NRBF stream")]
    InvalidUtf8,
    #[error("depth or allocation limit exceeded")]
    LimitExceeded,
}

pub type Result<T> = std::result::Result<T, NrbfError>;

#[derive(Debug, Clone)]
pub enum NrbfValue {
    Null,
    Bool(bool),
    Byte(u8),
    SByte(i8),
    Char(char),
    Int16(i16),
    UInt16(u16),
    Int32(i32),
    UInt32(u32),
    Int64(i64),
    UInt64(u64),
    Single(f32),
    Double(f64),
    Decimal(String),
    DateTime(i64),
    TimeSpan(i64),
    String(String),
    Ref(i32),
    Object {
        class_name: String,
        fields: HashMap<String, NrbfValue>,
    },
    Array(Vec<NrbfValue>),
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
enum BinaryType {
    Primitive(u8),
    String,
    Object,
    SystemClass(String),
    Class(String, i32),
    ObjectArray,
    StringArray,
    PrimitiveArray(u8),
}

#[derive(Debug, Clone)]
struct ClassSchema {
    name: String,
    member_names: Vec<String>,
    member_types: Vec<BinaryType>,
}

/// Decoded MS-NRBF object graph with ID lookup table.
#[derive(Debug)]
pub struct NrbfGraph {
    pub root_id: i32,
    pub objects: HashMap<i32, NrbfValue>,
}

impl NrbfGraph {
    /// Dereferences `NrbfValue::Ref(id)` chains safely (bounded to prevent cycles).
    pub fn resolve<'a>(&'a self, mut val: &'a NrbfValue) -> &'a NrbfValue {
        for _ in 0..16 {
            match val {
                NrbfValue::Ref(id) => match self.objects.get(id) {
                    Some(target) => val = target,
                    None => return val,
                },
                other => return other,
            }
        }
        val
    }

    pub fn root(&self) -> Option<&NrbfValue> {
        self.objects.get(&self.root_id)
    }

    /// Extracts a `Dictionary<string, object>` (such as Qiqqa's `DictionaryBasedObject`) into a map.
    pub fn extract_dictionary<'a>(&'a self, val: &'a NrbfValue) -> HashMap<String, &'a NrbfValue> {
        let mut out = HashMap::new();
        let resolved = self.resolve(val);
        let fields = match resolved {
            NrbfValue::Object { fields, .. } => fields,
            _ => return out,
        };

        // DictionaryBasedObject wraps `attributes` (or `DictionaryBasedObject+attributes`) -> Dictionary<string,object>
        let dict_val = fields
            .get("attributes")
            .or_else(|| fields.get("DictionaryBasedObject+attributes"))
            .map(|v| self.resolve(v))
            .unwrap_or(resolved);

        if let NrbfValue::Object { fields: dfields, .. } = dict_val
            && let Some(kvp_arr) = dfields.get("KeyValuePairs").map(|v| self.resolve(v))
                && let NrbfValue::Array(items) = kvp_arr {
                    for item in items {
                        if let NrbfValue::Object { fields: kf, .. } = self.resolve(item)
                            && let (Some(k), Some(v)) = (kf.get("key"), kf.get("value"))
                                && let NrbfValue::String(ks) = self.resolve(k) {
                                    out.insert(ks.clone(), self.resolve(v));
                                }
                    }
                }
        out
    }

    /// Extracts a `List<T>` (`_items` + `_size`) into a slice of resolved element references.
    pub fn extract_list<'a>(&'a self, val: &'a NrbfValue) -> Vec<&'a NrbfValue> {
        let resolved = self.resolve(val);
        if let NrbfValue::Object { fields, .. } = resolved {
            let size = fields
                .get("_size")
                .and_then(|v| match self.resolve(v) {
                    NrbfValue::Int32(n) => Some((*n).max(0) as usize),
                    _ => None,
                })
                .unwrap_or(usize::MAX);
            if let Some(NrbfValue::Array(items)) = fields.get("_items").map(|v| self.resolve(v)) {
                return items
                    .iter()
                    .take(size)
                    .map(|el| self.resolve(el))
                    .filter(|el| !matches!(el, NrbfValue::Null))
                    .collect();
            }
        }
        Vec::new()
    }

    /// Formats a .NET `System.Guid` struct (`_a.._k`) into standard canonical hyphenated UUID string.
    pub fn extract_guid(&self, val: &NrbfValue) -> Option<String> {
        if let NrbfValue::Object { class_name, fields } = self.resolve(val)
            && class_name.contains("Guid") {
                let a = as_i32(fields.get("_a")?)? as u32;
                let b = as_i16(fields.get("_b")?)? as u16;
                let c = as_i16(fields.get("_c")?)? as u16;
                let d = as_u8(fields.get("_d")?)?;
                let e = as_u8(fields.get("_e")?)?;
                let f = as_u8(fields.get("_f")?)?;
                let g = as_u8(fields.get("_g")?)?;
                let h = as_u8(fields.get("_h")?)?;
                let i = as_u8(fields.get("_i")?)?;
                let j = as_u8(fields.get("_j")?)?;
                let k = as_u8(fields.get("_k")?)?;
                return Some(format!(
                    "{a:08x}-{b:04x}-{c:04x}-{d:02x}{e:02x}-{f:02x}{g:02x}{h:02x}{i:02x}{j:02x}{k:02x}"
                ));
            }
        None
    }

    pub fn as_str<'a>(&'a self, val: &'a NrbfValue) -> Option<&'a str> {
        match self.resolve(val) {
            NrbfValue::String(s) => Some(s.as_str()),
            _ => None,
        }
    }

    pub fn as_f64(&self, val: &NrbfValue) -> Option<f64> {
        match self.resolve(val) {
            NrbfValue::Double(v) => Some(*v),
            NrbfValue::Single(v) => Some(*v as f64),
            NrbfValue::Int32(v) => Some(*v as f64),
            NrbfValue::Int64(v) => Some(*v as f64),
            NrbfValue::Object { class_name, fields } if class_name.contains("Nullable") => {
                fields.get("value").and_then(|inner| self.as_f64(inner))
            }
            _ => None,
        }
    }

    pub fn as_bool(&self, val: &NrbfValue) -> Option<bool> {
        match self.resolve(val) {
            NrbfValue::Bool(b) => Some(*b),
            _ => None,
        }
    }
}

fn as_i32(v: &NrbfValue) -> Option<i32> {
    match v {
        NrbfValue::Int32(n) => Some(*n),
        _ => None,
    }
}
fn as_i16(v: &NrbfValue) -> Option<i16> {
    match v {
        NrbfValue::Int16(n) => Some(*n),
        _ => None,
    }
}
fn as_u8(v: &NrbfValue) -> Option<u8> {
    match v {
        NrbfValue::Byte(n) => Some(*n),
        _ => None,
    }
}

/// Parses an MS-NRBF binary stream (e.g., `.brain` or legacy Qiqqa `BinaryFormatter` blob).
pub fn parse_nrbf(bytes: &[u8]) -> Result<NrbfGraph> {
    let mut r = Reader {
        data: bytes,
        pos: 0,
        schemas: HashMap::new(),
        objects: HashMap::new(),
        root_id: 0,
    };
    r.parse_stream()?;
    Ok(NrbfGraph {
        root_id: r.root_id,
        objects: r.objects,
    })
}

struct Reader<'a> {
    data: &'a [u8],
    pos: usize,
    schemas: HashMap<i32, ClassSchema>,
    objects: HashMap<i32, NrbfValue>,
    root_id: i32,
}

impl<'a> Reader<'a> {
    fn read_u8(&mut self) -> Result<u8> {
        let b = *self.data.get(self.pos).ok_or(NrbfError::Eof(self.pos))?;
        self.pos += 1;
        Ok(b)
    }

    fn read_exact(&mut self, n: usize) -> Result<&'a [u8]> {
        if self.pos + n > self.data.len() {
            return Err(NrbfError::Eof(self.pos));
        }
        let s = &self.data[self.pos..self.pos + n];
        self.pos += n;
        Ok(s)
    }

    fn read_i16(&mut self) -> Result<i16> {
        Ok(i16::from_le_bytes(self.read_exact(2)?.try_into().unwrap()))
    }
    fn read_u16(&mut self) -> Result<u16> {
        Ok(u16::from_le_bytes(self.read_exact(2)?.try_into().unwrap()))
    }
    fn read_i32(&mut self) -> Result<i32> {
        Ok(i32::from_le_bytes(self.read_exact(4)?.try_into().unwrap()))
    }
    fn read_u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(self.read_exact(4)?.try_into().unwrap()))
    }
    fn read_i64(&mut self) -> Result<i64> {
        Ok(i64::from_le_bytes(self.read_exact(8)?.try_into().unwrap()))
    }
    fn read_u64(&mut self) -> Result<u64> {
        Ok(u64::from_le_bytes(self.read_exact(8)?.try_into().unwrap()))
    }
    fn read_f32(&mut self) -> Result<f32> {
        Ok(f32::from_le_bytes(self.read_exact(4)?.try_into().unwrap()))
    }
    fn read_f64(&mut self) -> Result<f64> {
        Ok(f64::from_le_bytes(self.read_exact(8)?.try_into().unwrap()))
    }

    /// Reads 7-bit LEB128 length-prefixed UTF-8 string per `[MS-NRBF]` §2.1.1.6.
    fn read_lp_string(&mut self) -> Result<String> {
        let mut len: usize = 0;
        let mut shift = 0u32;
        for _ in 0..5 {
            let b = self.read_u8()?;
            len |= ((b & 0x7F) as usize) << shift;
            if (b & 0x80) == 0 {
                break;
            }
            shift += 7;
        }
        if len > 64 * 1024 * 1024 {
            return Err(NrbfError::LimitExceeded);
        }
        let raw = self.read_exact(len)?;
        std::str::from_utf8(raw)
            .map(|s| s.to_string())
            .map_err(|_| NrbfError::InvalidUtf8)
    }

    fn parse_stream(&mut self) -> Result<()> {
        while self.pos < self.data.len() {
            let rec = self.read_u8()?;
            match rec {
                0 => {
                    // SerializedStreamHeader
                    self.root_id = self.read_i32()?;
                    let _header_id = self.read_i32()?;
                    let _major = self.read_i32()?;
                    let _minor = self.read_i32()?;
                }
                11 => {
                    // MessageEnd
                    break;
                }
                12 => {
                    // BinaryLibrary
                    let _lib_id = self.read_i32()?;
                    let _lib_name = self.read_lp_string()?;
                }
                _ => {
                    self.parse_record_body(rec, 0)?;
                }
            }
        }
        Ok(())
    }

    fn parse_record_body(&mut self, rec: u8, depth: usize) -> Result<NrbfValue> {
        if depth > 64 {
            return Err(NrbfError::LimitExceeded);
        }
        match rec {
            1 => {
                // ClassWithId
                let obj_id = self.read_i32()?;
                let meta_id = self.read_i32()?;
                let schema = self
                    .schemas
                    .get(&meta_id)
                    .cloned()
                    .ok_or(NrbfError::InvalidRecordType {
                        record_type: rec,
                        offset: self.pos,
                    })?;
                let val = self.read_class_members(&schema, depth + 1)?;
                self.objects.insert(obj_id, val.clone());
                Ok(val)
            }
            4 => {
                // SystemClassWithMembersAndTypes
                let (obj_id, schema) = self.read_class_info_and_types(false)?;
                self.schemas.insert(obj_id, schema.clone());
                let val = self.read_class_members(&schema, depth + 1)?;
                self.objects.insert(obj_id, val.clone());
                Ok(val)
            }
            5 => {
                // ClassWithMembersAndTypes
                let (obj_id, schema) = self.read_class_info_and_types(true)?;
                self.schemas.insert(obj_id, schema.clone());
                let val = self.read_class_members(&schema, depth + 1)?;
                self.objects.insert(obj_id, val.clone());
                Ok(val)
            }
            6 => {
                // BinaryObjectString
                let obj_id = self.read_i32()?;
                let s = self.read_lp_string()?;
                let val = NrbfValue::String(s);
                self.objects.insert(obj_id, val.clone());
                Ok(val)
            }
            7 => {
                // BinaryArray
                let obj_id = self.read_i32()?;
                let array_type = self.read_u8()?;
                let rank = self.read_i32()? as usize;
                let mut total: usize = 1;
                for _ in 0..rank {
                    let len = self.read_i32()?.max(0) as usize;
                    total = total.saturating_mul(len);
                }
                // LowerBounds present for offset array types 3,4,5
                if matches!(array_type, 3..=5) {
                    for _ in 0..rank {
                        let _lb = self.read_i32()?;
                    }
                }
                let type_enum = self.read_u8()?;
                let elem_type = self.read_additional_type_info(type_enum)?;
                let mut elems = Vec::with_capacity(total.min(4096));
                let mut i = 0;
                while i < total {
                    match elem_type {
                        BinaryType::Primitive(p) => {
                            elems.push(self.read_primitive(p)?);
                            i += 1;
                        }
                        _ => {
                            let (v, count) = self.read_value_record_or_nulls(depth + 1)?;
                            if count > 1 {
                                for _ in 0..count {
                                    elems.push(NrbfValue::Null);
                                }
                                i += count;
                            } else {
                                elems.push(v);
                                i += 1;
                            }
                        }
                    }
                }
                let arr = NrbfValue::Array(elems);
                self.objects.insert(obj_id, arr.clone());
                Ok(arr)
            }
            8 => {
                // MemberPrimitiveTyped
                let prim = self.read_u8()?;
                self.read_primitive(prim)
            }
            9 => {
                // MemberReference
                let id_ref = self.read_i32()?;
                Ok(NrbfValue::Ref(id_ref))
            }
            10 => Ok(NrbfValue::Null), // ObjectNull
            12 => {
                // Inline BinaryLibrary preceding a record
                let _lib_id = self.read_i32()?;
                let _lib_name = self.read_lp_string()?;
                let next_rec = self.read_u8()?;
                self.parse_record_body(next_rec, depth + 1)
            }
            15 => {
                // ArraySinglePrimitive
                let obj_id = self.read_i32()?;
                let len = self.read_i32()?.max(0) as usize;
                let prim = self.read_u8()?;
                let mut elems = Vec::with_capacity(len.min(65536));
                for _ in 0..len {
                    elems.push(self.read_primitive(prim)?);
                }
                let arr = NrbfValue::Array(elems);
                self.objects.insert(obj_id, arr.clone());
                Ok(arr)
            }
            16 => {
                // ArraySingleObject
                let obj_id = self.read_i32()?;
                let len = self.read_i32()?.max(0) as usize;
                let mut elems = Vec::with_capacity(len.min(4096));
                let mut i = 0;
                while i < len {
                    let (v, count) = self.read_value_record_or_nulls(depth + 1)?;
                    if count > 1 {
                        for _ in 0..count {
                            elems.push(NrbfValue::Null);
                        }
                        i += count;
                    } else {
                        elems.push(v);
                        i += 1;
                    }
                }
                let arr = NrbfValue::Array(elems);
                self.objects.insert(obj_id, arr.clone());
                Ok(arr)
            }
            17 => {
                // ArraySingleString
                let obj_id = self.read_i32()?;
                let len = self.read_i32()?.max(0) as usize;
                let mut elems = Vec::with_capacity(len.min(4096));
                let mut i = 0;
                while i < len {
                    let (v, count) = self.read_value_record_or_nulls(depth + 1)?;
                    if count > 1 {
                        for _ in 0..count {
                            elems.push(NrbfValue::Null);
                        }
                        i += count;
                    } else {
                        elems.push(v);
                        i += 1;
                    }
                }
                let arr = NrbfValue::Array(elems);
                self.objects.insert(obj_id, arr.clone());
                Ok(arr)
            }
            _ => Err(NrbfError::InvalidRecordType {
                record_type: rec,
                offset: self.pos.saturating_sub(1),
            }),
        }
    }

    fn read_value_record_or_nulls(&mut self, depth: usize) -> Result<(NrbfValue, usize)> {
        let mut rec = self.read_u8()?;
        while rec == 12 {
            // BinaryLibrary can precede any class definition record
            let _lib_id = self.read_i32()?;
            let _lib_name = self.read_lp_string()?;
            rec = self.read_u8()?;
        }
        match rec {
            13 => {
                // ObjectNullMultiple256
                let cnt = self.read_u8()? as usize;
                Ok((NrbfValue::Null, cnt))
            }
            14 => {
                // ObjectNullMultiple
                let cnt = self.read_i32()?.max(0) as usize;
                Ok((NrbfValue::Null, cnt))
            }
            _ => Ok((self.parse_record_body(rec, depth)?, 1)),
        }
    }

    fn read_class_info_and_types(&mut self, has_library_id: bool) -> Result<(i32, ClassSchema)> {
        let obj_id = self.read_i32()?;
        let name = self.read_lp_string()?;
        let member_count = self.read_i32()?.max(0) as usize;
        let mut member_names = Vec::with_capacity(member_count);
        for _ in 0..member_count {
            member_names.push(self.read_lp_string()?);
        }
        let mut type_enums = Vec::with_capacity(member_count);
        for _ in 0..member_count {
            type_enums.push(self.read_u8()?);
        }
        let mut member_types = Vec::with_capacity(member_count);
        for te in type_enums {
            member_types.push(self.read_additional_type_info(te)?);
        }
        if has_library_id {
            let _lib_id = self.read_i32()?;
        }
        Ok((
            obj_id,
            ClassSchema {
                name,
                member_names,
                member_types,
            },
        ))
    }

    fn read_additional_type_info(&mut self, type_enum: u8) -> Result<BinaryType> {
        Ok(match type_enum {
            0 => BinaryType::Primitive(self.read_u8()?),
            1 => BinaryType::String,
            2 => BinaryType::Object,
            3 => BinaryType::SystemClass(self.read_lp_string()?),
            4 => {
                let cname = self.read_lp_string()?;
                let lib_id = self.read_i32()?;
                BinaryType::Class(cname, lib_id)
            }
            5 => BinaryType::ObjectArray,
            6 => BinaryType::StringArray,
            7 => BinaryType::PrimitiveArray(self.read_u8()?),
            _ => {
                return Err(NrbfError::InvalidRecordType {
                    record_type: type_enum,
                    offset: self.pos.saturating_sub(1),
                });
            }
        })
    }

    fn read_class_members(&mut self, schema: &ClassSchema, depth: usize) -> Result<NrbfValue> {
        let mut fields = HashMap::with_capacity(schema.member_names.len());
        for (name, ty) in schema.member_names.iter().zip(schema.member_types.iter()) {
            let v = match ty {
                BinaryType::Primitive(p) => self.read_primitive(*p)?,
                _ => {
                    let (val, _) = self.read_value_record_or_nulls(depth + 1)?;
                    val
                }
            };
            fields.insert(name.clone(), v);
        }
        Ok(NrbfValue::Object {
            class_name: schema.name.clone(),
            fields,
        })
    }

    fn read_primitive(&mut self, code: u8) -> Result<NrbfValue> {
        Ok(match code {
            1 => NrbfValue::Bool(self.read_u8()? != 0),
            2 => NrbfValue::Byte(self.read_u8()?),
            3 => {
                // UTF-8 encoded single char (1..=4 bytes)
                let b0 = self.read_u8()?;
                let len = if (b0 & 0x80) == 0 {
                    1
                } else if (b0 & 0xE0) == 0xC0 {
                    2
                } else if (b0 & 0xF0) == 0xE0 {
                    3
                } else {
                    4
                };
                let mut buf = [0u8; 4];
                buf[0] = b0;
                for slot in buf.iter_mut().take(len).skip(1) {
                    *slot = self.read_u8()?;
                }
                let ch = std::str::from_utf8(&buf[..len])
                    .ok()
                    .and_then(|s| s.chars().next())
                    .unwrap_or('\u{FFFD}');
                NrbfValue::Char(ch)
            }
            5 => NrbfValue::Decimal(self.read_lp_string()?),
            6 => NrbfValue::Double(self.read_f64()?),
            7 => NrbfValue::Int16(self.read_i16()?),
            8 => NrbfValue::Int32(self.read_i32()?),
            9 => NrbfValue::Int64(self.read_i64()?),
            10 => NrbfValue::SByte(self.read_u8()? as i8),
            11 => NrbfValue::Single(self.read_f32()?),
            12 => NrbfValue::TimeSpan(self.read_i64()?),
            13 => NrbfValue::DateTime(self.read_i64()?),
            14 => NrbfValue::UInt16(self.read_u16()?),
            15 => NrbfValue::UInt32(self.read_u32()?),
            16 => NrbfValue::UInt64(self.read_u64()?),
            17 => NrbfValue::Null,
            18 => NrbfValue::String(self.read_lp_string()?),
            _ => return Err(NrbfError::InvalidPrimitive(code)),
        })
    }
}
