// Small optional panel on the existing encrypted private-file page. Only opaque
// frames and per-output wrapped keys may enter a downloadable Blob.
export function stageControls(nonce, destination, probeOnly) {
  if (probeOnly)
    return (
      '<section id="stage"><button data-op="probe">驗證私人接收連線 / Kiểm tra kết nối riêng</button><p id="stage-state" role="status"></p></section><script nonce="' +
      nonce +
      '">(' +
      client.toString() +
      ')(' +
      JSON.stringify(destination) +
      ')</script>'
    );
  return (
    '<section id="stage"><h2>私人接收站 / Bộ nhận riêng</h2><button data-op="open">建立或讀取 / Mở</button> <button data-op="resume">繼續原擷取 / Tiếp tục</button> <button data-op="step">準備分段 / Chuẩn bị</button><p id="stage-state" role="status"></p><details><summary>Dot 交付 / Giao cho Dot</summary><code id="stage-proof"></code><label>Dot 公開回覆 <input id="stage-key" autocomplete="off"></label><label>起始幀 <input id="stage-index" type="number" min="0" value="0"></label><button data-op="read">準備密文 / Chuẩn bị bản mã</button> <button data-op="save" id="stage-save" hidden>下載密文 / Tải bản mã</button><p><label>已驗證 V2 SHA-256 / SHA-256 V2 đã xác minh <input id="stage-hash" autocomplete="off" maxlength="64"></label></p><button data-op="disk">確認本機檔案 / Xác nhận tệp cục bộ</button> <button data-op="delivered">確認交付 / Xác nhận bàn giao</button></details></section><script nonce="' +
    nonce +
    '">(' +
    client.toString() +
    ')(' +
    JSON.stringify(destination) +
    ')</script>'
  );
}
function client(destination) {
  const root = document.getElementById('stage'),
    status = root.querySelector('#stage-state'),
    link = root.querySelector('#stage-save');
  let locked = false,
    objectUrl,
    prepared;
  async function call(action, state, extra = {}) {
    const headers = {
      'X-Observation-Scope': 'v150-portable-business-v2',
      'X-Observation-Destination': destination,
      'X-Stage-Action': action,
      ...extra,
    };
    if (state) {
      headers['X-Stage-Revision'] = String(state.rev);
      headers['X-Stage-Generation'] = String(state.generation);
    }
    const r = await fetch(location.pathname, {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
    });
    if (!r.ok) throw Error();
    return r.json();
  }
  root.addEventListener('click', async (event) => {
    const op = event.target.dataset.op;
    if (!op || locked) return;
    locked = true;
    try {
      if (op === 'probe') {
        const result = await call('probe');
        if (result.transportVerified !== true) throw Error();
        status.textContent = '私人連線已核對。 / Đã xác minh kết nối riêng.';
        return;
      }
      if (op === 'save') {
        const current = await call('status');
        if (
          !prepared ||
          !objectUrl ||
          prepared.id !== current.id ||
          prepared.head !== current.head ||
          prepared.generation !== current.generation ||
          !current.finished
        )
          throw Error();
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = prepared.filename;
        root.append(a);
        a.click();
        a.remove();
        status.textContent =
          '已交給瀏覽器下載。 / Đã chuyển cho trình duyệt tải xuống.';
        return;
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      link.hidden = true;
      let s = await call(['open', 'resume'].includes(op) ? op : 'status');
      if (op === 'disk' || op === 'delivered') {
        const sha = root.querySelector('#stage-hash').value.trim();
        if (!s.finished || !/^[0-9a-f]{64}$/.test(sha)) throw Error();
        s = await call(op, s, { 'X-Stage-File-SHA': sha });
      }
      if (op === 'step')
        while (!s.finished) {
          s = await call('step', s);
          status.textContent = s.rev + ' / ' + s.frames;
        }
      if (op === 'read') {
        if (!s.finished) throw Error();
        const [spki, proof] = root
          .querySelector('#stage-key')
          .value.trim()
          .split('.');
        const first = Number(root.querySelector('#stage-index').value);
        if (!Number.isSafeInteger(first) || first < 0 || first >= s.frames)
          throw Error();
        const rows = [];
        let size = 0;
        for (
          let n = first;
          n < s.frames && rows.length < 32 && size < 8 * 1024 ** 2;
          n++
        ) {
          const item = await call('read', s, {
            'X-Stage-Ordinal': String(n),
            'X-Stage-Output-SPKI': spki,
            'X-Stage-Output-Proof': proof,
          });
          const line = JSON.stringify(item) + '\n';
          rows.push(line);
          size += line.length;
        }
        const latest = await call('status');
        if (latest.head !== s.head || latest.generation !== s.generation)
          throw Error();
        objectUrl = URL.createObjectURL(
          new Blob(rows, { type: 'application/octet-stream' }),
        );
        prepared = {
          id: s.id,
          head: s.head,
          generation: s.generation,
          filename:
            'stage-' +
            s.id +
            '-' +
            first +
            '-' +
            (first + rows.length) +
            '.sealed',
        };
        link.hidden = false;
      }
      status.textContent = JSON.stringify({
        id: s.id,
        steps: s.rev,
        frames: s.frames,
        bytes: s.bytes,
        head: s.head,
        kid: s.kid,
        finished: s.finished,
        expires: s.expires,
        disk: s.disk,
        delivered: s.delivered,
        cutCertified: false,
      });
      root.querySelector('#stage-proof').textContent = s.challenge || '';
    } catch {
      status.textContent =
        '已停止，請重新核對登入與工作狀態。 / Đã dừng. Kiểm tra đăng nhập và tiến độ.';
    } finally {
      locked = false;
    }
  });
}
