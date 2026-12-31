use serde::Serialize;

/// Código estable que la interfaz usa para explicar el error en palabras.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorCode {
    NotARepo,
    Io,
    Git,
}

/// Error tipado que cruza la IPC como `{ code, message }`.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("la carpeta no es un repositorio git")]
    NotARepo,
    #[error("error de entrada/salida: {0}")]
    Io(#[from] std::io::Error),
    #[error("git falló: {0}")]
    Git(String),
}

impl Error {
    pub fn code(&self) -> ErrorCode {
        match self {
            Error::NotARepo => ErrorCode::NotARepo,
            Error::Io(_) => ErrorCode::Io,
            Error::Git(_) => ErrorCode::Git,
        }
    }
}

#[derive(Serialize)]
pub struct ErrorPayload {
    pub code: ErrorCode,
    pub message: String,
}

impl From<&Error> for ErrorPayload {
    fn from(e: &Error) -> Self {
        Self { code: e.code(), message: e.to_string() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_payload_lleva_codigo_y_mensaje() {
        let p = ErrorPayload::from(&Error::NotARepo);
        assert_eq!(p.code, ErrorCode::NotARepo);
        assert!(p.message.contains("repositorio"));
    }
}
