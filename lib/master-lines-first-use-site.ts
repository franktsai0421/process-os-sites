import hosting from '../.openai/hosting.json';

/** Restrict the one-time creation of a LINES owner to the registered shared TEST project. */
export function allowsLinesFirstUse(request: Request): boolean {
  return hosting.project_id === 'appgprj_6ad9abaff47c8191846eb9821034696b'
    && new URL(request.url).origin === 'https://process-os-test.franktsai0421.chatgpt.site';
}
