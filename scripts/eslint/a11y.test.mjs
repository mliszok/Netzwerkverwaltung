import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Linter } from 'eslint';
import { accessibleJsxRecommended } from './a11y.mjs';

const linter = new Linter();
const config = [{
  ...accessibleJsxRecommended,
  languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  linterOptions: { reportUnusedDisableDirectives: 'error' },
}];
const check = code => linter.verify(code, config);

test('Autofokus wird auch bei dynamischen MUI-Ausdrücken konservativ erkannt', () => {
  for (const attribute of ['autoFocus', 'autoFocus={true}', 'autoFocus={!creation}', 'autoFocus={preset === CUSTOM}', 'autoFocus={enabled}', 'autoFocus={false}']) {
    const findings = check(`const view = <TextField ${attribute} />;`);
    assert.deepEqual(findings.map(finding => finding.ruleId), ['jsx-a11y/no-autofocus'], attribute);
  }
  assert.equal(check('const view = <TextField label="Name" />;').length, 0);
});

test('Begründete Dialogausnahmen bleiben aktiv und andere Regeln bleiben prüfbar', () => {
  const source = `const view = <TextField
    // eslint-disable-next-line jsx-a11y/no-autofocus -- bewusster Dialogfokus
    autoFocus={!creation}
  />;`;
  assert.equal(check(source).length, 0);
  const cases = [
    ['<img src="rack.png" />', 'jsx-a11y/alt-text'],
    ['<label>Hostname</label>', 'jsx-a11y/label-has-associated-control'],
    ['<button aria-labl="Speichern">Speichern</button>', 'jsx-a11y/aria-props'],
    ['<div role="unbekannt" />', 'jsx-a11y/aria-role'],
    ['<div onClick={() => {}}>Öffnen</div>', 'jsx-a11y/click-events-have-key-events'],
    ['<a>Details</a>', 'jsx-a11y/anchor-is-valid'],
  ];
  for (const [jsx, rule] of cases) assert.ok(check(`const view = ${jsx};`).some(finding => finding.ruleId === rule), rule);
});
