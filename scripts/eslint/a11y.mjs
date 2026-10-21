import jsxA11yX from 'eslint-plugin-jsx-a11y-x';

// Der Fork wertet manche dynamischen Ausdrücke bei autoFocus als false.
// Attribute deshalb wie bisher konservativ prüfen, auch bei MUI-Komponenten.
// Bewusste Dialogausnahmen bleiben unter jsx-a11y/no-autofocus dokumentiert.
export const conservativeNoAutofocus = {
  meta: {
    type: 'problem',
    docs: { description: 'Autofokus nur mit ausdrücklich begründeter Ausnahme verwenden.' },
    schema: [],
    messages: { unexpected: 'Autofokus kann die Bedienung beeinträchtigen. Eine bewusste Ausnahme muss begründet werden.' },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type === 'JSXIdentifier' && node.name.name === 'autoFocus') {
          context.report({ node, messageId: 'unexpected' });
        }
      },
    };
  },
};

const accessibleJsx = {
  ...jsxA11yX,
  rules: { ...jsxA11yX.rules, 'no-autofocus': conservativeNoAutofocus },
};

// Den bisherigen Namespace beibehalten: vorhandene begründete Ausnahmen
// bleiben wirksam. Die Regeln kommen aus dem ESLint-10-kompatiblen Fork.
export const accessibleJsxRecommended = {
  ...jsxA11yX.configs.recommended,
  plugins: { 'jsx-a11y': accessibleJsx },
  rules: Object.fromEntries(Object.entries(jsxA11yX.configs.recommended.rules)
    .map(([name, value]) => [name.replace(/^jsx-a11y-x\//, 'jsx-a11y/'), value])),
};
