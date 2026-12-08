// Traduce los errores más comunes de git a una frase que dice qué pasó y qué hacer.
// El texto original se sigue mostrando completo debajo: esto solo es la explicación para humanos.

interface Rule { test: RegExp; hint: string }

// El orden importa: gana la primera regla que coincide (de la causa más concreta a la más general).
const RULES: Rule[] = [
  { test: /se canceló: superó el límite/, hint: 'La operación tardó demasiado y se canceló. Si el repo tiene hooks que corren pruebas o builds, revisa el estado del repo antes de reintentar.' },
  { test: /Please tell me who you are|unable to auto-detect email address|empty ident name/i,
    hint: 'Git no sabe tu nombre ni tu correo. Configúralos una vez en la terminal: git config --global user.name "Tu Nombre" y git config --global user.email "tu@correo.com".' },
  { test: /index\.lock|Another git process seems to be running/i,
    hint: 'Otro proceso de git está usando este repo (o se quedó a medias). Espera a que termine; si no hay ninguno abierto, borra el archivo .git/index.lock.' },
  { test: /\[rejected\].*\((fetch first|non-fast-forward)\)|Updates were rejected because the (remote|tip)/i,
    hint: 'Alguien subió cambios al servidor antes que tú. Usa el botón de la barra de estado (Subir o Sincronizar): primero trae sus cambios, reaplica los tuyos encima y luego sube.' },
  { test: /\[remote rejected\].*(protected branch|pre-receive hook declined)|GH006|protected branch hook declined/i,
    hint: 'El servidor no permite subir directo a esta rama (está protegida). Sube tus cambios a otra rama y abre un pull request.' },
  { test: /Authentication failed|could not read Username|Permission denied \(publickey\)|invalid username or password|The requested URL returned error: 40[13]|terminal prompts disabled/i,
    hint: 'El servidor rechazó tus credenciales. Revisa tu acceso (token de GitHub, gestor de credenciales o llave SSH); suele bastar con hacer un git push una vez desde la terminal para volver a iniciar sesión.' },
  { test: /Repository not found|does not appear to be a git repository|not found.*repository/i,
    hint: 'No se encontró el repositorio en el servidor, o tu cuenta no tiene acceso. Revisa la URL del remoto (git remote -v) y tus permisos.' },
  { test: /Could not resolve host|unable to access|Connection (timed out|refused)|Network is unreachable|Operation timed out|Failed to connect/i,
    hint: 'No se pudo conectar con el servidor. Revisa tu conexión a internet o la VPN y vuelve a intentarlo.' },
  { test: /hook declined|husky|lint-staged|pre-commit:|pre-push:/i,
    hint: 'Las validaciones automáticas del proyecto (hooks) no pasaron. Al final del detalle está el paso que falló; corrígelo y vuelve a intentarlo.' },
  { test: /failed to push some refs/i,
    hint: 'El push no se completó. Si el detalle muestra pruebas o un build, fueron las validaciones del proyecto (hook pre-push): revisa el final del detalle para ver qué falló.' },
  { test: /Your local changes to the following files would be overwritten|would be overwritten by (merge|checkout)|untracked working tree files would be overwritten/i,
    hint: 'Tienes cambios sin guardar en archivos que esta operación también modifica. Haz commit de tus cambios o guárdalos en Stash, y vuelve a intentarlo.' },
  { test: /Not possible to fast-forward|Diverging branches can't be fast-forwarded|fast-forward/i,
    hint: 'Tu rama y la del servidor tienen cambios distintos, así que no se puede avanzar directo. Usa Sincronizar (trae y reaplica tus commits) o haz un merge.' },
  { test: /cannot (pull|rebase) with rebase: You have unstaged changes|Hay cambios sin commitear/i,
    hint: 'Para reaplicar tus commits el repo debe estar limpio. Haz commit de tus cambios o guárdalos en Stash primero.' },
  { test: /CONFLICT|Merge conflict|could not apply/i,
    hint: 'Hay conflictos: el mismo trozo de código cambió en los dos lados. Ábrelos en tu editor, elige qué queda, márcalos como resueltos y continúa.' },
  { test: /nothing to commit|No hay cambios preparados/i,
    hint: 'No hay nada marcado para el commit. Marca los archivos que quieres incluir en la pestaña Cambios.' },
  { test: /has no upstream branch|no tracking information|no upstream configured/i,
    hint: 'Esta rama todavía no está conectada con una rama del servidor. Usa Publicar rama en la barra de estado.' },
  { test: /not a git repository/i,
    hint: 'Esa carpeta ya no es un repositorio de git (¿se movió o se borró la carpeta .git?). Quítala de la lista y vuelve a agregarla.' },
];

/** Explicación en lenguaje claro para un mensaje de error de git, o null si no se reconoce. */
export function explainGitError(message: string): string | null {
  for (const r of RULES) if (r.test.test(message)) return r.hint;
  return null;
}
