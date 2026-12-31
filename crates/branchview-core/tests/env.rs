use std::fs;
use std::process::Command;

use branchview_core::envfile;
use tempfile::TempDir;

fn repo() -> TempDir {
    let d = TempDir::new().unwrap();
    Command::new("git").args(["init", "-q", "-b", "main"]).current_dir(d.path()).status().unwrap();
    fs::write(d.path().join(".gitignore"), ".env\n").unwrap();
    d
}

#[test]
fn lista_env_en_raiz_y_subcarpetas_sin_entrar_en_node_modules() {
    let d = repo();
    fs::write(d.path().join(".env"), "A=1\n").unwrap();
    fs::write(d.path().join(".env.local"), "B=2\n").unwrap();
    fs::create_dir_all(d.path().join("apps/web")).unwrap();
    fs::write(d.path().join("apps/web/.env"), "C=3\n").unwrap();
    fs::create_dir_all(d.path().join("node_modules/x")).unwrap();
    fs::write(d.path().join("node_modules/x/.env"), "NO=1\n").unwrap();
    fs::write(d.path().join("notenv.txt"), "x").unwrap();

    let list = envfile::list(d.path()).unwrap();
    let names: Vec<_> = list.iter().map(|f| f.file.as_str()).collect();
    assert_eq!(names, [".env", ".env.local", "apps/web/.env"]);
    assert!(list[0].ignored); // .env está en .gitignore
    assert!(!list[1].ignored); // .env.local no: se avisa
}

#[test]
fn lee_y_guarda_de_forma_atomica_conservando_permisos() {
    let d = repo();
    fs::write(d.path().join(".env"), "A=1\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(d.path().join(".env"), fs::Permissions::from_mode(0o640)).unwrap();
    }
    assert_eq!(envfile::read(d.path(), ".env").unwrap().content, "A=1\n");
    let saved = envfile::write(d.path(), ".env", "A=2\nB=3\n").unwrap();
    assert_eq!(saved.content, "A=2\nB=3\n");
    assert_eq!(fs::read_to_string(d.path().join(".env")).unwrap(), "A=2\nB=3\n");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(fs::metadata(d.path().join(".env")).unwrap().permissions().mode() & 0o777, 0o640);
    }
    // sin restos de archivos temporales
    assert!(fs::read_dir(d.path()).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(".env-tmp")));
}

#[test]
fn un_archivo_nuevo_se_crea_con_permisos_privados() {
    let d = repo();
    envfile::write(d.path(), ".env.local", "X=1\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(fs::metadata(d.path().join(".env.local")).unwrap().permissions().mode() & 0o777, 0o600);
    }
}

#[test]
fn rechaza_rutas_peligrosas_y_nombres_que_no_son_env() {
    let d = repo();
    fs::write(d.path().join("secreto.txt"), "x").unwrap();
    for bad in ["../.env", "/etc/passwd", "a/../../.env", "secreto.txt", ".git/.env", "node_modules/.env", "", "C:/x/.env", ".envrc"] {
        assert!(envfile::read(d.path(), bad).is_err(), "read {bad}");
        assert!(envfile::write(d.path(), bad, "x").is_err(), "write {bad}");
    }
    assert!(envfile::write(d.path(), ".env", "a\0b").is_err());
    assert!(envfile::write(d.path(), "no-existe/.env", "x").is_err()); // la carpeta no existe
}

#[cfg(unix)]
#[test]
fn rechaza_enlaces_simbolicos_y_carpetas_enlazadas_hacia_fuera() {
    let d = repo();
    let fuera = TempDir::new().unwrap();
    fs::write(fuera.path().join("real"), "secreto").unwrap();
    std::os::unix::fs::symlink(fuera.path().join("real"), d.path().join(".env")).unwrap();
    assert!(envfile::read(d.path(), ".env").is_err());
    assert!(envfile::write(d.path(), ".env", "x").is_err());
    assert_eq!(fs::read_to_string(fuera.path().join("real")).unwrap(), "secreto"); // no se tocó

    std::os::unix::fs::symlink(fuera.path(), d.path().join("enlace")).unwrap();
    assert!(envfile::write(d.path(), "enlace/.env", "x").is_err());
    assert!(!fuera.path().join(".env").exists());
}

#[test]
fn rechaza_archivos_demasiado_grandes() {
    let d = repo();
    let big = "A=1\n".repeat(80_000);
    assert!(envfile::write(d.path(), ".env", &big).is_err());
    fs::write(d.path().join(".env"), &big).unwrap();
    assert!(envfile::read(d.path(), ".env").is_err());
}
