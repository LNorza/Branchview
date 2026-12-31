import { explainGitError } from './explain';

describe('explainGitError', () => {
  const cases: [string, RegExp][] = [
    [" ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to 'github.com:x/y.git'", /antes que tú/],
    [' ! [rejected]        main -> main (non-fast-forward)', /antes que tú/],
    ["fatal: Authentication failed for 'https://github.com/x/y.git/'", /credenciales/],
    ['git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.', /credenciales/],
    ["fatal: unable to access 'https://github.com/x/y.git/': Could not resolve host: github.com", /conectar con el servidor/],
    ["pre-push: falló 'typecheck'.\nerror: failed to push some refs to 'origin'", /hooks/],
    ["error: failed to push some refs to 'origin'", /push no se completó/],
    ['error: Your local changes to the following files would be overwritten by merge:\n\ta.txt', /Stash/],
    ['git push se canceló: superó el límite de 900 s.', /tardó demasiado/],
    ["fatal: Unable to create '/r/.git/index.lock': File exists.", /index\.lock/],
    ['Author identity unknown\n*** Please tell me who you are.', /git config --global user\.name/],
    ['CONFLICT (content): Merge conflict in a.txt', /conflictos/],
    ['fatal: The current branch x has no upstream branch.', /Publicar rama/],
  ];
  it.each(cases)('explica %#', (msg, re) => expect(explainGitError(msg) ?? '').toMatch(re));
  it('devuelve null si no lo reconoce', () => expect(explainGitError('algo totalmente distinto')).toBeNull());
});
