// Sicherheitsuntergrenze nach den Node.js-Korrekturen vom 21.10.2026.
// Ausschließlich die im Projekt geprüfte 24er-LTS-Reihe zulassen: Ein höherer
// Major allein garantiert nicht, dass dessen Sicherheitskorrekturen vorliegen.
const version = /^24\.(\d+)\.(\d+)$/.exec(process.versions.node);
if (!version || Number(version[1]) < 22 || (Number(version[1]) === 22 && Number(version[2]) < 1)) {
  console.error(
    `Node.js ${process.versions.node} wird nicht unterstützt. Node.js 24 LTS ab 24.22.1 installieren (siehe .nvmrc).`,
  );
  process.exitCode = 1;
} else {
  console.log(`Node.js ${process.versions.node}: Sicherheitsuntergrenze 24.22.1 erfüllt.`);
}
