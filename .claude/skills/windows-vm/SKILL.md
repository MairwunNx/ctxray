---
name: windows-vm
description: Runs ctxray on Windows 11 ARM in a throwaway UTM virtual machine on the owner's Mac – install.ps1, Scoop, PowerShell 5.1 and 7, cmd, paths with spaces and Cyrillic, L1–L4, and bun test – and deletes the machine afterwards. Use when a change touches paths, processes, installers, or anything else that can behave differently on Windows.
---

# Test on Windows 11 in a UTM VM

The VM is disposable: build it, test, and delete it in the same task. Everything below runs from the Mac. The VM lives in UTM's container, its helper files in a folder of your choice, `$VM` below (not inside the repository).

## 1. What the owner does

- **The ISO.** Microsoft's download API rejects scripted requests (“Sentinel marked this request as rejected”), so don't fetch it yourself. Open the official page with `open https://www.microsoft.com/en-us/software-download/windows11arm64` and ask the owner to download “Windows 11 (multi-edition ISO for Arm64)”, about 6 GB, then to tell you its path. Reuse an ISO already in `~/Downloads`.
- **No activation.** Windows runs unactivated: a watermark, no personalisation, nothing else missing.

## 2. Build the VM (about 15 minutes, no clicks)

1. `brew install --cask utm` if `/Applications/UTM.app` is missing.
2. UTM's guest tools: `curl -fsSL -o $VM/utm-guest-tools.iso https://getutm.app/downloads/utm-guest-tools-latest.iso`, mount it with `hdiutil attach -nobrowse -readonly`, and copy its files to `$VM/tools/`.
3. A key and a password just for this VM: `ssh-keygen -t ed25519 -N "" -f $VM/id_ed25519`, a random password in `$VM/password.txt`.
4. `bun .claude/skills/windows-vm/unattend.ts "/Volumes/UTM Guest Tools/Autounattend.xml" $VM/id_ed25519.pub "$PASSWORD" > $VM/tools/Autounattend.xml`, then `hdiutil makehybrid -iso -joliet -default-volume-name UTM_TOOLS -o $VM/unattend-tools.iso $VM/tools`. The file has to replace the guest tools' own: Setup reads the first `Autounattend.xml` it finds, and the drivers must stay on drive `E:`.
5. Create the VM with AppleScript, the install ISO first and the tools ISO second:

   ```applescript
   tell application "UTM"
     set vm to make new virtual machine with properties {backend:qemu, configuration:{name:"ctxray-win11", architecture:"aarch64", memory:8192, cpu cores:4, hypervisor:true, uefi:true, tpm:true, drives:{{removable:true, interface:USB, source:POSIX file "<iso>"}, {removable:true, interface:USB, source:POSIX file "<VM>/unattend-tools.iso"}, {interface:NVMe, guest size:65536}}}}
     set cfg to configuration of vm
     set displays of cfg to {{hardware:"virtio-ramfb"}}
     update configuration of vm with cfg
     return id of vm
   end tell
   ```

   A VM made this way has no display until you add one, and without a display `capture screen` answers “Operation not available”.
6. `utmctl start <id>`. Windows' “Press any key to boot from CD” lasts a few seconds. If it passes, the firmware drops into the UEFI shell: there type `bun .claude/skills/windows-vm/keys.ts <id> 'fs0:\n\\efi\\boot\\bootaa64.efi\n'` and press keys a few times with `keys.ts <id> ' '`. Use `keys.ts` for anything but letters: UTM's `input keystroke` maps through the Mac's layout.
7. Watch with `tell application "UTM" to capture screen (virtual machine id "<id>") to POSIX file "<png>"` and read the PNG. Setup takes about 7 minutes. After the first logon a PowerShell window installs OpenSSH Server from Windows Update, another 5 to 10 minutes: its progress bar is no hang.
8. `utmctl ip-address <id>` gives the address once the guest tools run (shared network, `192.168.64.x`). `ssh -i $VM/id_ed25519 -o UserKnownHostsFile=$VM/known_hosts ctxray@<ip> ver` answers when the VM is ready.

## 3. Drive it

- **Commands.** The SSH shell is cmd. Send PowerShell as `powershell -NoProfile -EncodedCommand <base64 of UTF-16LE>`, or `pwsh` once installed: no quoting trouble, Cyrillic intact. Start the script with `[Console]::OutputEncoding = [Text.Encoding]::UTF8`, reread `PATH` from the registry (`[Environment]::GetEnvironmentVariable("Path", "Machine")` and `"User"`), since sshd keeps the PATH it started with, and wrap it in `& { … } *>&1 | Out-String`, or progress records arrive as CLIXML. For cmd, begin with `chcp 65001 >nul`.
- **No TTY.** `ssh -tt` to this sshd returns nothing at all, not even `echo`. To see the live view, run it in the desktop session: `schtasks /create /f /tn ctxray-ink /sc once /st 23:59 /it /ru ctxray /tr "C:\Users\ctxray\AppData\Local\Microsoft\WindowsApps\wt.exe pwsh -NoExit -File C:\Users\ctxray\ink.ps1"`, `schtasks /run /tn ctxray-ink`, then capture the screen. `wt.exe` needs its full path there.
- **Tools.** `winget install --id Git.Git -e --silent --accept-source-agreements --accept-package-agreements --disable-interactivity`, the same for `Microsoft.PowerShell`. Scoop: `iex "& {$(irm get.scoop.sh)} -RunAsAdmin"`, then `scoop install bun`.
- **Your build.** Compile for the VM on the Mac with `compile("<out>/ctxray.exe", await reportClient(), "bun-windows-arm64")` from `scripts/lib/compile.ts` and `scp` it over. Mind `PATH` order: a Scoop shim of a release wins over `%LOCALAPPDATA%\Programs\ctxray`, so call your build by its full path.
- **The repository.** `git bundle create repo.bundle master` on the Mac, `scp` it over, and `git clone` it with `core.symlinks=true` set first (Developer Mode or an administrator, which the SSH user is). Don't unpack `git archive` with `tar`: it turns links to folders into links to files (`Mode la---`), and the fixtures with linked skills fail. For the next change, `git fetch` a new bundle and `git reset --hard FETCH_HEAD`.

## 4. What to check

- `irm https://github.com/MairwunNx/ctxray/releases/latest/download/install.ps1 | iex` in PowerShell 5.1, with `CTXRAY_VERSION` first and then without: the second run updates, the user `PATH` gains one entry, and a new shell finds `ctxray`.
- `scoop bucket add mairwunnx https://github.com/MairwunNx/scoop-bucket`, `scoop install mairwunnx/ctxray`, `scoop update ctxray`.
- From a subfolder of a project whose path holds spaces and Cyrillic, like `C:\Users\ctxray\Проекты\my app\src`, in PowerShell 5.1, pwsh, and cmd: `ctxray config`, `inspect`, `test --layer L1-L4`, and `-C <dir>` from elsewhere. Once with git and once without it on `PATH`.
- A skills folder linked with `New-Item -ItemType SymbolicLink`.
- `bun test` of the repository: it passes on Windows, and CI doesn't run it there (the owner's call), so this VM is where Windows gets checked. Bun's `fs.cp` with `verbatimSymlinks` and `symlink` without a type make links to folders that read as nothing on Windows: copy with `cloneTree` and link with `linkLike` from `#shared/infra`.

## 5. Clean up

Keep the VM, stopped, while an open task still needs Windows: a new one takes about 20 minutes. Then:

`utmctl stop <id>`, `utmctl delete <id>`, `hdiutil detach` the mounted images, and `rm -rf $VM`. Leave the ISO in `~/Downloads` to the owner.
