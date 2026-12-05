# Windows 私人擷取檔的本機離線接收

此工具把已在指定私人 NTFS 目錄落地的 `.capture` 從同一個受保護的檔案 handle，透過本機二進位管線送往已核准的 WSL2 Linux 接收端。V2、收據與暫存全部位於該發行版的私人 ext4 磁碟。網頁擷取、來源批准、V2 格式、POSIX 接收器及同站覆蓋政策沿用 #242。收據的 `cutCertified:false` 表示尚無可驗證的跨儲存時間切點。

## 先備條件

- Windows 64 位元、PowerShell 7、支援原生目錄選擇的桌面 Chrome 或 Edge。使用核准的一般 Windows 帳戶、獨立非同步 NTFS 目錄，以及明確核准的本機 WSL2 發行版。兩處明文儲存、可能殘留的暫存、磁碟加密與保留期限均須符合批准；OneDrive、Drive、網路共享及同步目錄不適用。一般 NTFS 路徑本身無法證明同步或管理員備份政策。
- Windows 擷取檔、其父目錄、WSL2 所在目錄及 ext4.vhdx 的 owner 須為操作帳戶，DACL 僅容許該 SID 與 SYSTEM。檔案必須為普通、單一硬連結的檔案。使用本機固定 NTFS 的絕對路徑，路徑長度上限 245 個字元。來源與發行版私有位置不得含重解析點。檢查使用實際 handle。操作期間檔案受到讀取租約保護。既有共享檔案或不適用的 ACL 會拒絕；工具不會改動來源及 Windows 權限。Windows 管理員、SYSTEM、Linux root 與操作帳戶本身是受信任的系統邊界。
- 由核准接收端的管理者預先準備 WSL2 與 Linux Node 24。確認 Windows 登錄資料中的發行版名稱與實際專用 ext4.vhdx 位置；離線工具只使用指定的位置。接收時以一般 Linux UID 執行；選定目錄須在本機 ext4、由該 UID 擁有、模式 0700，所有祖先皆由 root 或使用者擁有且其他群組與帳戶無寫權限。每次作業名須全新。允許的擷取檔最多 1,040 MiB。可用磁碟空間應同時計入擷取檔、拆出的成員、最終 V2 與 WSL 虛擬磁碟成長。
- Linux 端應由可信管理者將下列程式放在唯讀的系統位置，檔案與上層目錄由 root 持有。從審核版本的 Linux checkout、使用已安裝的鎖定相依套件建置；依該環境管理程序安裝 Node 24 到 /usr/bin/node。preparation 可提前完成，接收本身無需連外。Windows 端的 PowerShell 與 C# 工具也須來自同一審核版本，存放於可信的本機程式目錄。此接收工具不下載或註冊發行版，也不改動系統設定。

~~~sh
install -d -m 755 /usr/lib/process-offline
node_modules/.bin/esbuild scripts/site-backup-observation-receiver.mjs --bundle --platform=node --format=esm --outfile=/usr/lib/process-offline/site-backup-observation-receiver.mjs
install -m 644 scripts/site-backup-offline-handoff.mjs /usr/lib/process-offline/handoff.mjs
~~~

## 接收與對帳

在 Windows 選定私人 NTFS 目錄完成擷取，用 Get-FileHash 獨立讀取該檔。核對完整路徑、長度和 SHA-256 並保存於私人紀錄。使用正式核准的 project、origin、程式 SHA、destination、WSL2 位置及第一次使用的 job 名稱。以下引數的值由操作員指定。對應的同機合成例子可見 tests/windows-observation/handoff-check.ps1。工具使用 Windows 的 System32/wsl.exe，透過 ArgumentList 與 binary stdin 傳輸，資料內容不經 PowerShell 文字編碼。

~~~powershell
$params = @{
  Capture = $capture
  ExpectedSHA256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $capture).Hash.ToLowerInvariant()
  Distribution = $approvedDistro
  DistributionDirectory = $approvedDistroDirectory
  LinuxUser = $approvedLinuxUser
  PrivateDirectory = $approvedLinuxDirectory
  Job = $newJob
  Project = $sourceProject
  Origin = $sourceOrigin
  Program = $sourceCommit
  Destination = $approvedDestination
}
& .\scripts\offline-windows\Receive-PrivateCapture.ps1 @params
~~~

成功後，Linux 內的 `<PrivateDirectory>/<Job>/verified/<id>/observed.backup` 與 `receipt.json` 是完成檔。核對收據的 captureFile.sha256 與 Windows 磁碟摘要，並用 sha256sum 對照收據中的 fileSha256。先在獨立空站驗證 preview/restore，再依核准保留期限處理私有擷取檔。若另需複製 V2 到其他目的地，必須另經該位置與收件人批准。操作員可在 WSL 內直接使用 V2。

每個 job 名稱由原子 mkdir 獨占。適用性檢查與擷取摘要通過後，既有 POSIX 接收器才發佈已驗證的 V2 及收據。正常失敗會清除本次中間檔並保留空作業目錄。使用新 job 名稱重試。斷電或強制終止可能留下未完成的私人工作目錄；不得將其中暫存視為成功，按約定清理。這條路徑不支援用原生 Windows Node 直接發佈還原檔。

## 啟用與回退

接收器可以先用合成資料驗證。實際 TEST 擷取另依 #242 的獨立批准、GitHub 審查及部署流程；必須核對同機 Windows 與 Linux 的私有位置、收件人及核准窗口。到期或撤回 grant 可阻止後續來源讀取，離線工具仍無來源站存取權。撤回工具時停止使用並按原本保留政策處理已落地檔案。
