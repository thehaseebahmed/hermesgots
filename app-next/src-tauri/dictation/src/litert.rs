//! The few LiteRT C calls the engine makes, loaded from `libLiteRt` at run time rather than linked.
//!
//! Google publishes the runtime as a prebuilt shared library (2.4.1 here, the version the phone's
//! Gradle build pins) for arm64 Macs and x86_64 Linux among others, and for no Intel Mac. Loading it
//! at run time lets one universal app build: an Intel Mac finds no library and reports local
//! transcription as not available, rather than failing to launch. It also lets the tests on Linux run
//! the real runtime over a real graph.
//!
//! Every struct LiteRT defines is kept opaque here: a tensor's type is read into a buffer the runtime
//! fills and handed back unread, so no layout from its headers is copied into this file. The only
//! value types crossed are the status code (an `int` enum), indices (`size_t`), the accelerator set
//! (`int`) and the environment option (`{int tag; {int type; union{...}}}`, ABI-stable by its header).

use std::ffi::{CStr, CString, c_char, c_int, c_void};
use std::path::Path;
use std::ptr::null_mut;
use std::sync::Arc;

use libloading::Library;

pub const VERSION: &str = "2.4.1";
pub const ACCELERATOR_CPU: c_int = 1;
pub const ACCELERATOR_GPU: c_int = 1 << 1;

type Status = c_int;
type Handle = *mut c_void;

const LOCK_READ: c_int = 0;
const LOCK_WRITE: c_int = 1;
const ENV_OPTION_RUNTIME_LIBRARY_DIR: c_int = 22;
const ANY_STRING: c_int = 8;

/// `LiteRtAny`: a type, then an 8-byte union (16 bytes on 64-bit, asserted by its header).
#[repr(C)]
struct Any {
    kind: c_int,
    value: *const c_char,
}

/// `LiteRtEnvOption`: a tag and a `LiteRtAny`, 24 bytes on 64-bit.
#[repr(C)]
struct EnvOption {
    tag: c_int,
    value: Any,
}

/// Room for a `LiteRtRankedTensorType` (72 bytes in 2.4.1), which only the runtime reads or writes.
#[repr(C, align(8))]
struct TensorType([u8; 256]);

struct Api {
    create_environment: unsafe extern "C" fn(c_int, *const EnvOption, *mut Handle) -> Status,
    destroy_environment: unsafe extern "C" fn(Handle),
    create_model_from_file: unsafe extern "C" fn(Handle, *const c_char, *mut Handle) -> Status,
    destroy_model: unsafe extern "C" fn(Handle),
    num_signatures: unsafe extern "C" fn(Handle, *mut usize) -> Status,
    signature: unsafe extern "C" fn(Handle, usize, *mut Handle) -> Status,
    signature_key: unsafe extern "C" fn(Handle, *mut *const c_char) -> Status,
    num_inputs: unsafe extern "C" fn(Handle, *mut usize) -> Status,
    input_name: unsafe extern "C" fn(Handle, usize, *mut *const c_char) -> Status,
    input_tensor: unsafe extern "C" fn(Handle, usize, *mut Handle) -> Status,
    num_outputs: unsafe extern "C" fn(Handle, *mut usize) -> Status,
    output_name: unsafe extern "C" fn(Handle, usize, *mut *const c_char) -> Status,
    output_tensor: unsafe extern "C" fn(Handle, usize, *mut Handle) -> Status,
    ranked_tensor_type: unsafe extern "C" fn(Handle, *mut TensorType) -> Status,
    create_options: unsafe extern "C" fn(*mut Handle) -> Status,
    destroy_options: unsafe extern "C" fn(Handle),
    set_accelerators: unsafe extern "C" fn(Handle, c_int) -> Status,
    create_compiled_model: unsafe extern "C" fn(Handle, Handle, Handle, *mut Handle) -> Status,
    destroy_compiled_model: unsafe extern "C" fn(Handle),
    input_requirements: unsafe extern "C" fn(Handle, usize, usize, *mut Handle) -> Status,
    output_requirements: unsafe extern "C" fn(Handle, usize, usize, *mut Handle) -> Status,
    create_buffer: unsafe extern "C" fn(Handle, *const TensorType, Handle, *mut Handle) -> Status,
    destroy_buffer: unsafe extern "C" fn(Handle),
    buffer_size: unsafe extern "C" fn(Handle, *mut usize) -> Status,
    lock: unsafe extern "C" fn(Handle, *mut *mut c_void, c_int) -> Status,
    unlock: unsafe extern "C" fn(Handle) -> Status,
    run: unsafe extern "C" fn(Handle, usize, usize, *mut Handle, usize, *mut Handle) -> Status,
}

/// The loaded runtime, shared by every handle made from it: none can outlive the library.
pub struct Runtime {
    api: Api,
    _library: Library,
}

fn check(status: Status, what: &str) -> Result<(), String> {
    if status == 0 {
        Ok(())
    } else {
        Err(format!("LiteRT {what} failed ({status})."))
    }
}

fn text(raw: *const c_char) -> String {
    if raw.is_null() {
        return String::new();
    }
    unsafe { CStr::from_ptr(raw) }
        .to_string_lossy()
        .into_owned()
}

fn c_path(path: &Path) -> Result<CString, String> {
    CString::new(path.to_string_lossy().as_bytes()).map_err(|error| error.to_string())
}

/// The library's file name on this system.
pub fn library_name() -> &'static str {
    if cfg!(target_os = "macos") {
        "libLiteRt.dylib"
    } else if cfg!(windows) {
        "libLiteRt.dll"
    } else {
        "libLiteRt.so"
    }
}

impl Runtime {
    /// Loads `libLiteRt` from `dir`. Fails, without touching anything else, where there is none.
    pub fn load(dir: &Path) -> Result<Arc<Self>, String> {
        let path = dir.join(library_name());
        if !path.is_file() {
            return Err("Local transcription isn’t available on this computer.".into());
        }
        // SAFETY: loading the runtime runs its initialisers, which is what it is for; the library is
        // Google's published build, pinned by SHA-256 when the app is packaged.
        let library = unsafe { Library::new(&path) }
            .map_err(|error| format!("Couldn't load LiteRT: {error}"))?;
        macro_rules! symbol {
            ($name:literal) => {
                // SAFETY: each field's type is the C declaration of that name in LiteRT 2.4.1's headers.
                *unsafe { library.get(concat!($name, "\0").as_bytes()) }
                    .map_err(|error| format!("LiteRT has no {}: {error}", $name))?
            };
        }
        let api = Api {
            create_environment: symbol!("LiteRtCreateEnvironment"),
            destroy_environment: symbol!("LiteRtDestroyEnvironment"),
            create_model_from_file: symbol!("LiteRtCreateModelFromFile"),
            destroy_model: symbol!("LiteRtDestroyModel"),
            num_signatures: symbol!("LiteRtGetNumModelSignatures"),
            signature: symbol!("LiteRtGetModelSignature"),
            signature_key: symbol!("LiteRtGetSignatureKey"),
            num_inputs: symbol!("LiteRtGetNumSignatureInputs"),
            input_name: symbol!("LiteRtGetSignatureInputName"),
            input_tensor: symbol!("LiteRtGetSignatureInputTensorByIndex"),
            num_outputs: symbol!("LiteRtGetNumSignatureOutputs"),
            output_name: symbol!("LiteRtGetSignatureOutputName"),
            output_tensor: symbol!("LiteRtGetSignatureOutputTensorByIndex"),
            ranked_tensor_type: symbol!("LiteRtGetRankedTensorType"),
            create_options: symbol!("LiteRtCreateOptions"),
            destroy_options: symbol!("LiteRtDestroyOptions"),
            set_accelerators: symbol!("LiteRtSetOptionsHardwareAccelerators"),
            create_compiled_model: symbol!("LiteRtCreateCompiledModel"),
            destroy_compiled_model: symbol!("LiteRtDestroyCompiledModel"),
            input_requirements: symbol!("LiteRtGetCompiledModelInputBufferRequirements"),
            output_requirements: symbol!("LiteRtGetCompiledModelOutputBufferRequirements"),
            create_buffer: symbol!("LiteRtCreateManagedTensorBufferFromRequirements"),
            destroy_buffer: symbol!("LiteRtDestroyTensorBuffer"),
            buffer_size: symbol!("LiteRtGetTensorBufferPackedSize"),
            lock: symbol!("LiteRtLockTensorBuffer"),
            unlock: symbol!("LiteRtUnlockTensorBuffer"),
            run: symbol!("LiteRtRunCompiledModel"),
        };
        Ok(Arc::new(Self {
            api,
            _library: library,
        }))
    }
}

struct EnvironmentRaw {
    runtime: Arc<Runtime>,
    raw: Handle,
}

// SAFETY: the raw handles are used behind the engine's one lock; LiteRT's objects aren't tied to a
// thread.
unsafe impl Send for EnvironmentRaw {}
unsafe impl Sync for EnvironmentRaw {}
unsafe impl Send for CompiledRaw {}
unsafe impl Sync for CompiledRaw {}

impl Drop for EnvironmentRaw {
    fn drop(&mut self) {
        unsafe { (self.runtime.api.destroy_environment)(self.raw) }
    }
}

/// A LiteRT environment, which finds its accelerator libraries (Metal on a Mac) in a folder.
#[derive(Clone)]
pub struct Environment(Arc<EnvironmentRaw>);

impl Environment {
    pub fn new(runtime: &Arc<Runtime>, accelerators_dir: &Path) -> Result<Self, String> {
        let dir = c_path(accelerators_dir)?;
        let option = EnvOption {
            tag: ENV_OPTION_RUNTIME_LIBRARY_DIR,
            value: Any {
                kind: ANY_STRING,
                value: dir.as_ptr(),
            },
        };
        let mut raw = null_mut();
        // SAFETY: one option, alive for the call; the runtime copies the string.
        let status = unsafe { (runtime.api.create_environment)(1, &option, &mut raw) };
        if status != 0 {
            raw = null_mut();
            check(
                unsafe { (runtime.api.create_environment)(0, std::ptr::null(), &mut raw) },
                "environment",
            )?;
        }
        Ok(Self(Arc::new(EnvironmentRaw {
            runtime: runtime.clone(),
            raw,
        })))
    }

    fn api(&self) -> &Api {
        &self.0.runtime.api
    }
}

struct CompiledRaw {
    env: Environment,
    model: Handle,
    compiled: Handle,
}

impl Drop for CompiledRaw {
    fn drop(&mut self) {
        let api = self.env.api();
        unsafe {
            (api.destroy_compiled_model)(self.compiled);
            (api.destroy_model)(self.model);
        }
    }
}

/// A graph compiled for one accelerator set; `signature` opens one named entry point of it.
#[derive(Clone)]
pub struct Compiled(Arc<CompiledRaw>);

impl Compiled {
    pub fn new(env: &Environment, path: &Path, accelerators: c_int) -> Result<Self, String> {
        let api = env.api();
        let file = c_path(path)?;
        let mut model = null_mut();
        check(
            unsafe { (api.create_model_from_file)(env.0.raw, file.as_ptr(), &mut model) },
            "model load",
        )?;
        let mut options = null_mut();
        if let Err(error) = check(unsafe { (api.create_options)(&mut options) }, "options") {
            unsafe { (api.destroy_model)(model) };
            return Err(error);
        }
        let mut compiled = null_mut();
        let result = check(
            unsafe { (api.set_accelerators)(options, accelerators) },
            "accelerators",
        )
        .and_then(|_| {
            check(
                unsafe { (api.create_compiled_model)(env.0.raw, model, options, &mut compiled) },
                "compile",
            )
        });
        unsafe { (api.destroy_options)(options) };
        if let Err(error) = result {
            unsafe { (api.destroy_model)(model) };
            return Err(error);
        }
        Ok(Self(Arc::new(CompiledRaw {
            env: env.clone(),
            model,
            compiled,
        })))
    }

    /// The entry point named by the first of `keys` the graph has (in that order of preference),
    /// with buffers for the named inputs and outputs, held in the order given.
    pub fn signature(
        &self,
        keys: &[&str],
        inputs: &[&str],
        outputs: &[&str],
    ) -> Result<Signature, String> {
        let api = self.0.env.api();
        let mut count = 0;
        check(
            unsafe { (api.num_signatures)(self.0.model, &mut count) },
            "signatures",
        )?;
        let mut named = Vec::new();
        for index in 0..count {
            let mut signature = null_mut();
            check(
                unsafe { (api.signature)(self.0.model, index, &mut signature) },
                "signature",
            )?;
            let mut key = std::ptr::null();
            check(
                unsafe { (api.signature_key)(signature, &mut key) },
                "signature key",
            )?;
            named.push((text(key), index, signature));
        }
        let found = keys
            .iter()
            .find_map(|wanted| named.iter().find(|(key, _, _)| key == wanted))
            // A graph with one entry point answers to "" as the phone's lookup does.
            .or_else(|| {
                if count == 1 && keys.contains(&"") {
                    named.first()
                } else {
                    None
                }
            });
        let Some((_, index, signature)) = found else {
            let known: Vec<&String> = named.iter().map(|(key, _, _)| key).collect();
            return Err(format!(
                "No matching signature ({}); the graph has {known:?}.",
                keys.join(", ")
            ));
        };
        let (index, signature) = (*index, *signature);
        let mut made = Signature {
            compiled: self.clone(),
            index,
            inputs: Vec::new(),
            outputs: Vec::new(),
        };
        for (names, is_input) in [(inputs, true), (outputs, false)] {
            let mut n = 0;
            let counted = if is_input {
                api.num_inputs
            } else {
                api.num_outputs
            };
            check(unsafe { counted(signature, &mut n) }, "signature size")?;
            let mut held = Vec::new();
            for slot in 0..n {
                let mut name = std::ptr::null();
                let read = if is_input {
                    api.input_name
                } else {
                    api.output_name
                };
                check(unsafe { read(signature, slot, &mut name) }, "tensor name")?;
                held.push(text(name));
            }
            if names.len() != held.len() {
                return Err(format!(
                    "The graph's entry point takes {held:?}, not {names:?}."
                ));
            }
            for wanted in names {
                let slot = held.iter().position(|one| one == wanted).ok_or_else(|| {
                    format!("The graph has no tensor {wanted} (it has {held:?}).")
                })?;
                let buffer = self.buffer(signature, index, slot, is_input)?;
                if is_input {
                    made.inputs.push(buffer)
                } else {
                    made.outputs.push(buffer)
                }
            }
        }
        Ok(made)
    }

    fn buffer(
        &self,
        signature: Handle,
        index: usize,
        slot: usize,
        is_input: bool,
    ) -> Result<Buffer, String> {
        let env = &self.0.env;
        let api = env.api();
        let mut tensor = null_mut();
        let pick = if is_input {
            api.input_tensor
        } else {
            api.output_tensor
        };
        check(unsafe { pick(signature, slot, &mut tensor) }, "tensor")?;
        let mut kind = TensorType([0; 256]);
        check(
            unsafe { (api.ranked_tensor_type)(tensor, &mut kind) },
            "tensor type",
        )?;
        let mut requirements = null_mut();
        let required = if is_input {
            api.input_requirements
        } else {
            api.output_requirements
        };
        check(
            unsafe { required(self.0.compiled, index, slot, &mut requirements) },
            "buffer requirements",
        )?;
        let mut raw = null_mut();
        check(
            unsafe { (api.create_buffer)(env.0.raw, &kind, requirements, &mut raw) },
            "buffer",
        )?;
        let mut size = 0;
        if let Err(error) = check(unsafe { (api.buffer_size)(raw, &mut size) }, "buffer size") {
            unsafe { (api.destroy_buffer)(raw) };
            return Err(error);
        }
        Ok(Buffer {
            env: env.clone(),
            raw,
            size,
            slot,
        })
    }
}

/// One tensor's buffer, mapped to host memory for each write and read.
pub struct Buffer {
    env: Environment,
    raw: Handle,
    size: usize,
    slot: usize,
}

// SAFETY: as for `Environment`.
unsafe impl Send for Buffer {}

impl Drop for Buffer {
    fn drop(&mut self) {
        unsafe { (self.env.api().destroy_buffer)(self.raw) }
    }
}

impl Buffer {
    fn write<T: Copy>(&mut self, values: &[T]) -> Result<(), String> {
        let api = self.env.api();
        let bytes = std::mem::size_of_val(values);
        if bytes > self.size {
            return Err(format!(
                "{bytes} bytes don't fit a {}-byte tensor.",
                self.size
            ));
        }
        let mut at = null_mut();
        check(unsafe { (api.lock)(self.raw, &mut at, LOCK_WRITE) }, "lock")?;
        // SAFETY: the runtime mapped `size` bytes at `at`, and `bytes` fits.
        unsafe {
            std::ptr::copy_nonoverlapping(values.as_ptr() as *const u8, at as *mut u8, bytes);
            std::ptr::write_bytes((at as *mut u8).add(bytes), 0, self.size - bytes);
        }
        check(unsafe { (api.unlock)(self.raw) }, "unlock")
    }

    pub fn write_f32(&mut self, values: &[f32]) -> Result<(), String> {
        self.write(values)
    }

    pub fn write_i32(&mut self, values: &[i32]) -> Result<(), String> {
        self.write(values)
    }

    /// The tensor's floats.
    pub fn read_f32(&self) -> Result<Vec<f32>, String> {
        let mut out = vec![0.0f32; self.size / 4];
        self.read_into(&mut out)?;
        Ok(out)
    }

    /// How many floats the tensor holds.
    pub fn floats(&self) -> usize {
        self.size / 4
    }

    /// Reads the tensor's floats into the front of `into`.
    pub fn read_into(&self, into: &mut [f32]) -> Result<(), String> {
        let api = self.env.api();
        let mut at = null_mut();
        check(unsafe { (api.lock)(self.raw, &mut at, LOCK_READ) }, "lock")?;
        let count = (self.size / 4).min(into.len());
        // SAFETY: the runtime mapped `size` bytes at `at`; `count` floats fit both sides.
        unsafe { std::ptr::copy_nonoverlapping(at as *const f32, into.as_mut_ptr(), count) };
        check(unsafe { (api.unlock)(self.raw) }, "unlock")
    }
}

/// One entry point of a compiled graph, with its buffers held across runs.
pub struct Signature {
    compiled: Compiled,
    index: usize,
    pub inputs: Vec<Buffer>,
    pub outputs: Vec<Buffer>,
}

impl Signature {
    pub fn run(&mut self) -> Result<(), String> {
        let api = self.compiled.0.env.api();
        // The runtime takes buffers in the entry point's own slot order.
        let mut ins: Vec<(usize, Handle)> =
            self.inputs.iter().map(|one| (one.slot, one.raw)).collect();
        ins.sort_by_key(|one| one.0);
        let mut outs: Vec<(usize, Handle)> =
            self.outputs.iter().map(|one| (one.slot, one.raw)).collect();
        outs.sort_by_key(|one| one.0);
        let mut ins: Vec<Handle> = ins.into_iter().map(|one| one.1).collect();
        let mut outs: Vec<Handle> = outs.into_iter().map(|one| one.1).collect();
        check(
            unsafe {
                (api.run)(
                    self.compiled.0.compiled,
                    self.index,
                    ins.len(),
                    ins.as_mut_ptr(),
                    outs.len(),
                    outs.as_mut_ptr(),
                )
            },
            "run",
        )
    }
}
