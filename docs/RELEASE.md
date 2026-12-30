# Ferro Board — Signed Releases & Auto-Updater Setup

Ferro Board uses `tauri-plugin-updater` and `tauri-plugin-process` to deliver signed in-app updates from **GitHub Releases** (`https://github.com/leileen/Ferro-Board/releases/latest/download/latest.json`).

## 3-Step Signing Setup

1. **Generate an Ed25519 updater keypair** (keep the private key secret):

   ```bash
   npx @tauri-apps/cli@2 signer generate -w ~/.tauri/ferro-board.key
   ```

   This prints a **public key** (`~/.tauri/ferro-board.key.pub`) and creates your encrypted **private key** (`~/.tauri/ferro-board.key`).

2. **Embed the public key in `src-tauri/tauri.conf.json`**:

   Replace `"REPLACE_WITH_TAURI_SIGNER_PUBLIC_KEY"` under `plugins.updater.pubkey` with the contents of `~/.tauri/ferro-board.key.pub`.

   > Note: When the placeholder value is present, Ferro Board starts normally and shows a friendly notice in **Settings → General → About & Updates** instead of crashing.

3. **Add signing secrets to GitHub Actions**:

   In **GitHub Repo → Settings → Secrets and variables → Actions**, add:
   - `TAURI_SIGNING_PRIVATE_KEY`: full contents of `~/.tauri/ferro-board.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: the password chosen in Step 1 (if any)

   During CI release builds, `bundle.createUpdaterArtifacts: true` automatically produces `.sig` signature files and `latest.json` alongside your platform installers when publishing with `tauri-apps/tauri-action`.
