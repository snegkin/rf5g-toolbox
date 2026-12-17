"""Записывает заголовки входящих запросов (для снятия HWID из Happ)."""
import base64
import datetime
import http.server
import sys

LOG = sys.argv[2] if len(sys.argv) > 2 else "requests.log"
# Пустая, но корректная подписка: одна нерабочая ссылка, чтобы Happ не ругался
BODY = base64.b64encode(
    b"vless://00000000-0000-0000-0000-000000000000@127.0.0.1:1?security=none&type=tcp#header-test\n"
)


class H(http.server.BaseHTTPRequestHandler):
    def _log(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n) if n else b""
        with open(LOG, "a") as f:
            f.write(f"[{datetime.datetime.now().isoformat()}] {self.client_address[0]}\n")
            f.write(f"{self.command} {self.path} {self.request_version}\n")
            for k, v in self.headers.items():
                f.write(f"{k}: {v}\n")
            f.write(f"BODY: {body!r}\n\n")

    def do_GET(self):
        self._log()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("profile-title", "header-test")
        self.send_header("Content-Length", str(len(BODY)))
        self.end_headers()
        self.wfile.write(BODY)

    do_POST = do_GET
    do_HEAD = do_GET


http.server.ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1])), H).serve_forever()
