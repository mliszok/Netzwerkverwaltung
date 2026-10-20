import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


with tempfile.TemporaryDirectory() as installation:
    Path(installation, '.env').write_text('APP_VERSION=1.42.0\n', encoding='utf-8')
    os.environ['INSTALL_DIR'] = installation
    spec = importlib.util.spec_from_file_location('nv_updater', Path(__file__).with_name('server.py'))
    updater = importlib.util.module_from_spec(spec)
    assert spec.loader
    spec.loader.exec_module(updater)


class UpdateSourceTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        root = Path(self.temporary.name)
        (root / '.env').write_text('APP_VERSION=1.74.0\nNV_SECRET_KEY=test-source-encryption-key-32-characters\nJWT_ACCESS_SECRET=keep-this-secret\n', encoding='utf-8')
        self.previous = updater.source_snapshot()
        self.patches = [patch.object(updater, 'INSTALL_DIR', root), patch.object(updater, 'SOURCE_FILE', root / '.update-source.json'), patch.object(updater, 'STATE_FILE', root / '.update-state.json')]
        for item in self.patches:
            item.start()
        updater.activate_source({'mode': 'official', 'repository': 'mliszok/Netzwerkverwaltung', 'registry': 'ghcr.io', 'namespace': 'mliszok', 'token': '', 'verifyAttestations': True})
        self.candidate = {'mode': 'custom', 'repository': 'example/network-copy', 'registry': 'ghcr.io', 'namespace': 'example', 'token': 'PRIVATE_SOURCE_TOKEN', 'verifyAttestations': True, 'expectedFingerprint': updater.public_source()['fingerprint']}

    def tearDown(self):
        updater.activate_source(self.previous)
        for item in reversed(self.patches):
            item.stop()
        self.temporary.cleanup()

    def test_saves_encrypted_token_and_restores_source_after_restart(self):
        with patch.object(updater, 'github_latest', return_value={'version': '1.75.0'}):
            result = updater.configure_source(self.candidate, True)
        self.assertNotIn('PRIVATE_SOURCE_TOKEN', json.dumps(result))
        stored = updater.SOURCE_FILE.read_text()
        self.assertNotIn('PRIVATE_SOURCE_TOKEN', stored)
        self.assertIn('tokenEnc', stored)
        updater.activate_source(self.previous)
        updater.load_source()
        self.assertEqual(updater.GITHUB_REPOSITORY, 'example/network-copy')
        self.assertEqual(updater.GITHUB_TOKEN, 'PRIVATE_SOURCE_TOKEN')
        self.assertTrue(updater.public_source()['hasToken'])

    def test_preview_and_failed_save_keep_previous_source(self):
        original = updater.source_snapshot()
        with patch.object(updater, 'github_latest', return_value={'version': '1.75.0'}):
            updater.configure_source(self.candidate, False)
        self.assertEqual(updater.source_snapshot(), original)
        self.assertFalse(updater.SOURCE_FILE.exists())
        with patch.object(updater, 'github_latest', side_effect=RuntimeError('Not accessible')):
            with self.assertRaises(RuntimeError):
                updater.configure_source(self.candidate, True)
        self.assertEqual(updater.source_snapshot(), original)

    def test_rejects_stale_configuration_and_invalid_source_without_network_access(self):
        with patch.object(updater, 'github_latest') as latest:
            with self.assertRaises(RuntimeError):
                updater.configure_source({**self.candidate, 'expectedFingerprint': '0' * 64}, True)
            with self.assertRaises(ValueError):
                updater.configure_source({**self.candidate, 'repository': '../private'}, False)
            with self.assertRaises(ValueError):
                updater.configure_source({**self.candidate, 'registry': 'registry.example;touch-pwned'}, False)
            latest.assert_not_called()

    def test_environment_updates_preserve_secrets_and_roll_back_removed_keys(self):
        updater.write_source_environment({'IMAGE_REGISTRY': 'ghcr.io', 'IMAGE_NAMESPACE': 'example'})
        text = (updater.INSTALL_DIR / '.env').read_text()
        self.assertIn('JWT_ACCESS_SECRET=keep-this-secret', text)
        self.assertIn('IMAGE_NAMESPACE=example', text)
        updater.write_source_environment({'IMAGE_NAMESPACE': None})
        self.assertNotIn('IMAGE_NAMESPACE=', (updater.INSTALL_DIR / '.env').read_text())

    def test_failed_state_write_restores_source_configuration(self):
        original = updater.source_snapshot()
        with patch.object(updater, 'github_latest', return_value={'version': '1.75.0'}), patch.object(updater, 'write_state', side_effect=OSError('disk full')):
            with self.assertRaises(OSError):
                updater.configure_source(self.candidate, True)
        self.assertEqual(updater.source_snapshot(), original)
        self.assertFalse(updater.SOURCE_FILE.exists())

    def test_compose_environment_cannot_override_the_selected_source_file(self):
        result = updater.subprocess.CompletedProcess(['sh'], 0, stdout='ok')
        with patch.dict(os.environ, {'IMAGE_REGISTRY': 'old.registry', 'IMAGE_NAMESPACE': 'old-owner'}), patch.object(updater.subprocess, 'run', return_value=result) as execute:
            self.assertEqual(updater.run(['sh', 'update.sh'], env={'IMAGE_REGISTRY': None, 'IMAGE_NAMESPACE': None, 'NV_ROLLBACK_NAMESPACE': 'old-owner'}), 'ok')
        environment = execute.call_args.kwargs['env']
        self.assertNotIn('IMAGE_REGISTRY', environment)
        self.assertNotIn('IMAGE_NAMESPACE', environment)
        self.assertEqual(environment['NV_ROLLBACK_NAMESPACE'], 'old-owner')


class UpdaterSecurityTests(unittest.TestCase):
    def test_only_strict_semver_is_accepted(self):
        self.assertEqual(updater.semver_tuple('1.43.0'), (1, 43, 0))
        for value in ('v1.43.0', '1.43', 'latest', '1.43.0;id'):
            with self.assertRaises(ValueError):
                updater.semver_tuple(value)

    def test_image_reference_is_built_only_from_safe_components(self):
        self.assertEqual(
            updater.image('netzwerkverwaltung-api', '1.43.0'),
            'ghcr.io/mliszok/netzwerkverwaltung-api:1.43.0',
        )

    def test_pulled_digest_must_match_release_manifest(self):
        digest = 'sha256:' + ('a' * 64)
        with patch.object(updater, 'run', return_value=json.dumps([f'ghcr.io/mliszok/app@{digest}'])):
            updater.verify_image_digest('ghcr.io/mliszok/app:1.43.0', digest)
        with patch.object(updater, 'run', return_value=json.dumps(['ghcr.io/mliszok/app@sha256:' + ('b' * 64)])):
            with self.assertRaises(RuntimeError):
                updater.verify_image_digest('ghcr.io/mliszok/app:1.43.0', digest)

    def test_self_refresh_uses_current_container_and_fixed_target_image(self):
        mounts = json.dumps([
            {'Source': '/srv/netzwerkverwaltung', 'Destination': '/installation'},
            {'Source': '/srv/docker-auth', 'Destination': '/docker-config'},
        ])
        environment = {
            'HOSTNAME': 'a' * 64,
            'UPDATER_HOST_UID': '1001',
            'UPDATER_HOST_GID': '100',
            'UPDATER_DOCKER_SOCKET_GID': '0',
        }
        with patch.dict(os.environ, environment), patch.object(updater, 'run', side_effect=[mounts, 'helper-id']) as run:
            updater.schedule_self_refresh('1.43.0', '12345678-1234-1234-1234-123456789abc')
        command = run.call_args_list[1].args[0]
        self.assertIn('a' * 64, command)
        self.assertIn('ghcr.io/mliszok/netzwerkverwaltung-updater:1.43.0', command)
        self.assertIn('NV_INSTALL_SOURCE=/srv/netzwerkverwaltung', command)
        self.assertIn('--user', command)
        self.assertIn('1001:100', command)
        self.assertIn('--group-add', command)
        self.assertNotIn('12345678-1234-1234-1234-123456789abc', command)


class UpdaterJobStateTests(unittest.TestCase):
    """Ein laufender Auftrag darf nur beim Start als abgebrochen gelten.

    Regressionsschutz: Die Bereinigung lag frueher in read_state() und lief
    damit bei jedem Statusabruf. Ein gerade gestarteter Auftrag wurde sofort
    als "abgebrochen" gemeldet, der Fortschritt war nie sichtbar und die echte
    Fehlermeldung wurde ueberschrieben.
    """

    def tearDown(self):
        if updater.STATE_FILE.exists():
            updater.STATE_FILE.unlink()

    def _write_job(self, state):
        updater.write_state({
            'latest': None,
            'lastCheckedAt': None,
            'job': {'id': 'job-1', 'state': state, 'stage': 'verify', 'message': 'laeuft'},
        })

    def test_read_state_leaves_a_running_job_untouched(self):
        for state in ('queued', 'running'):
            self._write_job(state)
            for _ in range(3):
                job = updater.read_state()['job']
                self.assertEqual(job['state'], state)
                self.assertEqual(job['message'], 'laeuft')

    def test_recover_marks_a_leftover_job_as_interrupted(self):
        self._write_job('running')
        updater.recover_interrupted_job()
        job = updater.read_state()['job']
        self.assertEqual(job['state'], 'failed')
        self.assertEqual(job['stage'], 'interrupted')
        self.assertIn('neu gestartet', job['message'])

    def test_recover_keeps_a_finished_job(self):
        updater.write_state({
            'latest': None,
            'lastCheckedAt': None,
            'job': {'id': 'job-1', 'state': 'success', 'stage': 'complete', 'message': 'fertig'},
        })
        updater.recover_interrupted_job()
        job = updater.read_state()['job']
        self.assertEqual(job['state'], 'success')
        self.assertEqual(job['message'], 'fertig')


class DeploymentInstallTests(unittest.TestCase):
    """Regressionsschutz: Die Skripte im Release-Paket sind 0555.

    Beim ersten Ausrollen landeten sie mit diesen Rechten unter /installation;
    jedes weitere Update scheiterte danach mit
    "[Errno 13] Permission denied", weil der Dienst mit cap_drop: ALL laeuft
    und das fehlende Schreibbit nicht uebergehen darf.
    """

    def test_install_file_ersetzt_auch_schreibgeschuetzte_datei(self):
        with tempfile.TemporaryDirectory() as ordner:
            quelle = Path(ordner, 'neu.sh')
            quelle.write_text('#!/bin/sh\necho neu\n', encoding='utf-8')
            quelle.chmod(0o555)
            ziel = Path(ordner, 'ziel.sh')
            ziel.write_text('#!/bin/sh\necho alt\n', encoding='utf-8')
            ziel.chmod(0o555)

            updater.install_file(quelle, ziel)

            self.assertIn('echo neu', ziel.read_text(encoding='utf-8'))
            self.assertEqual([], [p.name for p in Path(ordner).glob('.*nv-neu*')])

    def test_install_deployment_ueberschreibt_schreibgeschuetzte_skripte(self):
        with tempfile.TemporaryDirectory() as paket, tempfile.TemporaryDirectory() as ziel:
            quell_skripte = Path(paket, 'scripts', 'deploy')
            quell_skripte.mkdir(parents=True)
            for name in ('update.sh', 'common.sh'):
                datei = quell_skripte / name
                datei.write_text(f'# neu {name}\n', encoding='utf-8')
                datei.chmod(0o555)

            ziel_skripte = Path(ziel, 'scripts', 'deploy')
            ziel_skripte.mkdir(parents=True)
            for name in ('update.sh', 'common.sh'):
                datei = ziel_skripte / name
                datei.write_text(f'# alt {name}\n', encoding='utf-8')
                datei.chmod(0o555)

            with patch.object(updater, 'INSTALL_DIR', Path(ziel)):
                updater.install_deployment(Path(paket))

            for name in ('update.sh', 'common.sh'):
                inhalt = (ziel_skripte / name).read_text(encoding='utf-8')
                self.assertEqual(f'# neu {name}\n', inhalt)
                self.assertTrue((ziel_skripte / name).stat().st_mode & 0o100, 'muss ausfuehrbar bleiben')


if __name__ == '__main__':
    unittest.main()
