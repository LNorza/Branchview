use serde::Serialize;

/// Código estable que la interfaz usa para explicar el error en palabras.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorCode {
    NotARepo,
    Io,
    Git,
    /// Falló el binario `git`; el mensaje es su salida de error tal cual.
    Cli,
    /// Argumentos que no tienen sentido (mensaje vacío, nombre de rama raro…).
    Invalid,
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
    #[error("{0}")]
    Cli(String),
    #[error("{0}")]
    Invalid(String),
}

pub type Result<T> = std::result::Result<T, Error>;

impl From<git2::Error> for Error {
    fn from(e: git2::Error) -> Self {
        Error::Git(e.message().to_owned())
    }
}

impl Error {
    pub fn code(&self) -> ErrorCode {
        match self {
            Error::NotARepo => ErrorCode::NotARepo,
            Error::Io(_) => ErrorCode::Io,
            Error::Git(_) => ErrorCode::Git,
            Error::Cli(_) => ErrorCode::Cli,
            Error::Invalid(_) => ErrorCode::Invalid,
        }
    }
}

impl Serialize for Error {
    fn serialize<S: serde::Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        ErrorPayload::from(self).serialize(s)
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
