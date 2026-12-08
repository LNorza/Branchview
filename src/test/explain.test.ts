import test from 'node:test';
import assert from 'node:assert';
import { explainGitError } from '../lib/explain';

test('explica los errores comunes de git en lenguaje claro', () => {
  const cases: [string, RegExp][] = [
    [' ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to \'github.com:x/y.git\'', /antes que tú/],
    [' ! [rejected]        main -> main (non-fast-forward)', /antes que tú/],
    ['remote: Invalid username or password.\nfatal: Authentication failed for \'https://github.com/x/y.git/\'', /credenciales/],
    ['git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.', /credenciales/],
    ['fatal: unable to access \'https://github.com/x/y.git/\': Could not resolve host: github.com', /conectar con el servidor/],
    ['pre-push: typecheck...\npre-push: falló \'typecheck\'.\nerror: failed to push some refs to \'origin\'', /hooks/],
    ['error: failed to push some refs to \'origin\'', /push no se completó/],
    ['error: Your local changes to the following files would be overwritten by merge:\n\ta.txt', /Stash/],
    ['fatal: Not possible to fast-forward, aborting.', /Sincronizar/],
    ['git push se canceló: superó el límite de 900 s.\n\nÚltima salida:\nCould not resolve host', /tardó demasiado/],
    ['fatal: Unable to create \'/r/.git/index.lock\': File exists.', /index\.lock/],
    ['Author identity unknown\n*** Please tell me who you are.', /git config --global user\.name/],
  ];
  for (const [msg, re] of cases) assert.match(explainGitError(msg) ?? '', re, msg);
  assert.strictEqual(explainGitError('algo totalmente distinto'), null);
});
