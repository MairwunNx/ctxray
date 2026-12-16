// Writes Autounattend.xml for a Windows 11 ARM VM in UTM, from the one UTM's guest tools ISO carries: the disk
// wiped and partitioned, Windows 11 Pro installed without a question, a local administrator `ctxray` that logs on
// once by itself, and OpenSSH Server with your public key.
//   bun unattend.ts <guest-tools-autounattend.xml> <id_ed25519.pub> <password> > Autounattend.xml
const [source, keyFile, password] = process.argv.slice(2);
if (!source || !keyFile || !password) throw new Error("usage: bun unattend.ts <autounattend.xml> <key.pub> <password>");
const key = (await Bun.file(keyFile).text()).trim();
const ARM = 'processorArchitecture="arm64" publicKeyToken="31bf3856ad364e35" language="neutral" versionScope="nonSxS"';
const xmlText = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const locale =
  "<InputLocale>en-US</InputLocale><SystemLocale>en-US</SystemLocale><UILanguage>en-US</UILanguage><UserLocale>en-US</UserLocale>";

const ssh = [
  "Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0",
  "Set-Service sshd -StartupType Automatic",
  "Start-Service sshd",
  "New-NetFirewallRule -Name sshd-any -DisplayName sshd-any -Protocol TCP -LocalPort 22 -Action Allow -Profile Any",
  `Set-Content -Encoding ascii -Path C:\\ProgramData\\ssh\\administrators_authorized_keys -Value '${key}'`,
  "icacls C:\\ProgramData\\ssh\\administrators_authorized_keys /inheritance:r /grant Administrators:F /grant SYSTEM:F",
  "Restart-Service sshd",
].join("; ");

const disk = `
            <DiskConfiguration>
                <Disk wcm:action="add">
                    <DiskID>0</DiskID>
                    <WillWipeDisk>true</WillWipeDisk>
                    <CreatePartitions>
                        <CreatePartition wcm:action="add"><Order>1</Order><Type>EFI</Type><Size>300</Size></CreatePartition>
                        <CreatePartition wcm:action="add"><Order>2</Order><Type>MSR</Type><Size>16</Size></CreatePartition>
                        <CreatePartition wcm:action="add"><Order>3</Order><Type>Primary</Type><Extend>true</Extend></CreatePartition>
                    </CreatePartitions>
                    <ModifyPartitions>
                        <ModifyPartition wcm:action="add"><Order>1</Order><PartitionID>1</PartitionID><Format>FAT32</Format></ModifyPartition>
                        <ModifyPartition wcm:action="add"><Order>2</Order><PartitionID>3</PartitionID><Format>NTFS</Format><Letter>C</Letter></ModifyPartition>
                    </ModifyPartitions>
                </Disk>
            </DiskConfiguration>
            <ImageInstall>
                <OSImage>
                    <InstallTo><DiskID>0</DiskID><PartitionID>3</PartitionID></InstallTo>
                    <InstallFrom><MetaData wcm:action="add"><Key>/IMAGE/NAME</Key><Value>Windows 11 Pro</Value></MetaData></InstallFrom>
                </OSImage>
            </ImageInstall>`;

const account = `<UserAccounts>
                <LocalAccounts>
                    <LocalAccount wcm:action="add">
                        <Name>ctxray</Name><Group>Administrators</Group>
                        <Password><Value>${password}</Value><PlainText>true</PlainText></Password>
                    </LocalAccount>
                </LocalAccounts>
            </UserAccounts>
            <AutoLogon><Enabled>true</Enabled><Username>ctxray</Username><LogonCount>1</LogonCount><Password><Value>${password}</Value><PlainText>true</PlainText></Password></AutoLogon>
            `;

// Each step changes the arm64 part only: the amd64 components stay as UTM wrote them.
const once = (text: string, from: string, to: string, after = 0) => {
  const at = text.indexOf(from, after);
  if (at < 0) throw new Error(`not found: ${from}`);
  return text.slice(0, at) + to + text.slice(at + from.length);
};
let xml = await Bun.file(source).text();
xml = once(
  xml,
  '<settings pass="windowsPE">',
  `<settings pass="windowsPE">
        <component name="Microsoft-Windows-International-Core-WinPE" ${ARM}>
            <SetupUILanguage><UILanguage>en-US</UILanguage></SetupUILanguage>${locale}
        </component>`,
);
const setup = `<component name="Microsoft-Windows-Setup" ${ARM}>`;
xml = once(xml, setup, setup + disk);
const pe = xml.indexOf(setup);
xml = once(xml, "<WillShowUI>Always</WillShowUI>", "<WillShowUI>OnError</WillShowUI>", pe);
xml = once(xml, "</ProductKey>", "</ProductKey>\n                <AcceptEula>true</AcceptEula>", pe);
xml = once(
  xml,
  '<settings pass="oobeSystem">',
  `<settings pass="oobeSystem">
        <component name="Microsoft-Windows-International-Core" ${ARM}>${locale}</component>`,
);
const shell = xml.indexOf(
  `<component name="Microsoft-Windows-Shell-Setup" ${ARM}>`,
  xml.indexOf('<settings pass="oobeSystem">'),
);
xml = once(xml, "<OOBE>", `${account}<OOBE>`, shell);
xml = once(
  xml,
  "<HideOnlineAccountScreens>",
  "<HideEULAPage>true</HideEULAPage><HideLocalAccountScreen>true</HideLocalAccountScreen><HideOEMRegistrationScreen>true</HideOEMRegistrationScreen><HideOnlineAccountScreens>",
  shell,
);
const tools = xml.lastIndexOf("utm-guest-tools-");
xml = once(xml, ".exe</CommandLine>", ".exe /S</CommandLine>", tools);
xml = once(
  xml,
  "</FirstLogonCommands>",
  `    <SynchronousCommand wcm:action="add">
                    <CommandLine>${xmlText(`powershell -NoProfile -ExecutionPolicy Bypass -Command "${ssh}"`)}</CommandLine>
                    <Description>OpenSSH Server</Description>
                    <Order>3</Order>
                </SynchronousCommand>
            </FirstLogonCommands>`,
  xml.lastIndexOf("</FirstLogonCommands>") - 1,
);
process.stdout.write(xml);
