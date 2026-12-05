# Windows 私人離線擷取驗收

所有指令只供合成資料。#242 程式版本為 `65a1e061cdd2698e1c7540e15ae1eaa2836c716a`。獨立驗收分支 `validation/windows-observation-20261205` 中的 `tests/windows-observation` 包含測試工具。請從該分支的已驗證提交工作目錄執行，先備妥 Node 24 與鎖檔指定的工具。接收工具須在其執行的作業系統上安裝對應的 esbuild。以下流程全程可在工具已備齊後離線進行，瀏覽器只連本機 loopback。

## Windows 端選擇私人磁碟

1. 使用原本的 Windows Chrome 或 Edge 桌面版與其實際管理政策。記錄瀏覽器、Windows、原生 Node、接收端及磁碟種類。首選停用同步的私人測試設定檔。明文資料夾應位於本機 NTFS，避免 OneDrive、Drive、企業同步、備份代理程式會複製的位置、重新導向資料夾、網路共享和 reparse point。另行確認磁碟與系統管理者的存取是否符合收件人批准。瀏覽器 API 無法證明這些條件。
2. 在私有本機資料夾內新建空的測試子目錄，避免拿既有目錄改權限。以 `Get-Acl -LiteralPath $dir` 核對 owner、是否受保護與實際可讀寫的 SID，亦核對在裡面新增的子目錄與檔案。用 `Get-Volume -DriveLetter C`（換實際磁碟代號）檢查檔案系統，以 `Get-Item -LiteralPath $dir -Force` 檢查其本身與各層父目錄。公司設備另請考慮備份權限與管理者；DACL 無法排除特權存取。驗收 VM 的測試目錄政策只授權該帳戶及 SYSTEM。
3. 在 PowerShell 從驗收 checkout 執行 `node tests/windows-observation/smoke.mjs interrupt`。同一台電腦手動開啟 `http://127.0.0.1:39427/synthetic-picker`。這會載入 #242 實際獨立頁，回應只來自寫死的合成資料；此步只驗證瀏覽器及本機磁碟。實站准入、D1/R2 讀取及去敏另由 #242 隔離測試驗證。
4. 初次按鈕先取消，確認畫面顯示 PICKER_CANCELLED、沒有 POST 或磁碟檔案。再次按鈕選同一私有目錄並核准原生權限。測試伺服器在第八步後截斷三次回應，檢查有 checkpoint 且沒有完成的 .capture。重載**同一分頁**、重新選原目錄。取得一份 observed-*.capture，獨立從磁碟讀算 SHA-256。若裝置政策拒絕，記錄拒絕原因並停用此交付路徑。若要重複，使用新空目錄並重啟測試伺服器。完成後用 Ctrl+C 停止。
5. 合成檔預期 4,106 bytes，SHA-256 為 `8c55d5940fbd1aad06af56c9f8753407337c34a939fe71373498de55b36a8f62`。以 PowerShell 比對，勿透過文字管線重新寫入檔案。Windows PowerShell 5 的輸出重導可能改變文字編碼。

~~~powershell
$files = @(Get-ChildItem -LiteralPath $dir -Filter 'observed-*.capture' -File)
if ($files.Count -ne 1 -or $files[0].Length -ne 4106) { throw '缺少唯一完整的合成擷取檔' }
$cap = $files[0].FullName
if ((Get-FileHash -LiteralPath $cap -Algorithm SHA256).Hash.ToLowerInvariant() -ne '8c55d5940fbd1aad06af56c9f8753407337c34a939fe71373498de55b36a8f62') { throw '合成檔摘要不符' }
~~~

## 原生 Windows 接收器的診斷

在已檢查 ACL 的私人測試目錄裡新建空的「接收輸出」資料夾，PowerShell 以 `$out` 指定其完整路徑。CLI bundle 也放在同一私人父目錄內，以 `$tool` 指定新的 .mjs 路徑。先備妥 Windows 版本的相依套件。不要在 Windows PowerShell 照貼 Linux 的 /tmp 或 node_modules/.bin/esbuild 範例。

~~~powershell
& .\node_modules\.bin\esbuild.cmd scripts/site-backup-observation-receiver.mjs --bundle --platform=node --format=esm "--outfile=$tool"
if ($LASTEXITCODE -ne 0) { throw 'esbuild 失敗' }
node -e "const fs=require('node:fs');console.log(process.platform,(fs.lstatSync(process.argv[1]).mode & 511).toString(8),fs.constants.O_NOFOLLOW)" "$out"
node "$tool" "$cap" "$out" appgprj_synthetic_windows https://windows.synthetic.invalid 7777777777777777777777777777777777777777 private-offline-synthetic
~~~

根目錄在建立 .preparing-* 之前必須通過 `(mode & 0o077) === 0`。Windows Node 的 stat mode 是依唯讀屬性推導，沒有驗證 NTFS DACL。Windows 不提供 POSIX O_NOFOLLOW 的保證。0600、0700 或更換 PowerShell 路徑無法補上這兩個性質。原生探針預期收到 OBS_PRIVATE_DIRECTORY，輸出目錄保持空。維持此拒絕，不改 guard，也不把 ACL 未受驗證的輸出當成功。

## 同一台 Windows、另用已具備的 WSL2 Linux 檔案系統

這是待獨立驗收的候選。先確定使用者已批准該發行版的本機 VHDX 位置、讀者、磁碟加密、暫存與保留期限。確認發行版支援、Node 24、Linux 版 esbuild 與 workerd 已安裝。不把 /mnt/c 的 chmod 回報當作 NTFS ACL 證據。下列 `src` 指向剛在 Windows 驗證的那份合成檔。使用確認屬於本機私人 Linux 檔案系統的 home，複製後獨立核對 SHA，再執行接收器。每次驗收使用新的空目錄。真實資料的任何第二位置均需另行批准。

~~~sh
set -eu
umask 077
findmnt -no FSTYPE,TARGET -T "$HOME"
# 先確認上行為本機 Linux 私人檔案系統，例如 WSL2 ext4
job=$(mktemp -d "$HOME/process-smoke-XXXXXXXX")
mkdir -m 700 "$job/output"
install -m 600 -- "$src" "$job/demo.capture"
echo '8c55d5940fbd1aad06af56c9f8753407337c34a939fe71373498de55b36a8f62  demo.capture' | (cd "$job" && sha256sum -c -)
node_modules/.bin/esbuild scripts/site-backup-observation-receiver.mjs --bundle --platform=node --format=esm --outfile="$job/receiver.mjs"
node "$job/receiver.mjs" "$job/demo.capture" "$job/output" appgprj_synthetic_windows https://windows.synthetic.invalid 7777777777777777777777777777777777777777 private-offline-synthetic
archive="$job/output/20261205000000000000000000000001/observed.backup"
echo '67b424835b197d1e9b7d1dc828adc5f31d054a33c4e77fda614f67076c031642  observed.backup' | (cd "$(dirname "$archive")" && sha256sum -c -)
node tests/windows-observation/restore-smoke.mjs "$archive"
~~~

最後一條只接受 2,530 bytes 且 SHA-256 完全符合的合成 V2；使用已有的隔離測試框架建立臨時空 D1/R2，經實際 preview、restore 核對九筆歷史、現況與獨立照片。臨時測試程式用完即移除。比對 receipt 中 captureFile.sha256、fileSha256、manifestSha256、archiveValidated:true 及 cutCertified:false，保留允許的證據，依期限處理測試暫存。

## 啟用及回退驗收

- **部署關閉版**與**啟用真實擷取**分開審核。確認 #242 HEAD、預設 grant 為 null、編譯後 GET/POST 404、原有同站覆蓋停用、沒有 schema/binding/env 異動。
- **啟用之前**須具備同類 Windows 桌面實際選擇器、取消、中斷重選、磁碟失敗／恢復、獨立落地 SHA、已核准接收端驗證、可用空站路徑。檢查正確範圍、可用空間、單一收件人、所有明文位置（含暫存及第二份）、本機 ACL/保留期限、UTC 起訖、TEST 精確 origin/project 與既有 Frank owner 綁定。共用、同步或非預期 reparse 路徑必須拒絕。原生 Windows 路徑另需經審查的 DACL 與檔案 handle/reparse 安全實作及失敗案例，或選擇已獨立驗收的 POSIX 接收端。
- 經分開的 GitHub 啟用 PR、審核、合併及部署。只向已批准 destination 擷取；拒絕非 owner、錯站、到期 grant、來源漂移或缺失必要引用。停用以撤回 grant 的 GitHub PR、合併及部署；覆核原入口和舊接續請求都回 404、沒有來源寫入、員工流程正常。已落地明文仍須依核准保留程序處理。共同切點仍未經證明，收據保持 cutCertified:false。
