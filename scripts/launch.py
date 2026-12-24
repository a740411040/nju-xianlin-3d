"""Serve the built campus over loopback and open it only after the port is bound."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import socket
import webbrowser


class CampusServer(ThreadingHTTPServer):
    allow_reuse_address = False

    def server_bind(self):
        # Windows allows two SO_REUSEADDR listeners to claim the same address.
        # An exclusive bind prevents a second launch serving the wrong window.
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class CampusFiles(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".mp3": "audio/mpeg",
    }


def main():
    dist = Path(__file__).resolve().parents[1] / "dist"
    if not (dist / "index.html").is_file():
        raise SystemExit("找不到 dist/index.html，请先运行 npm run build。")
    handler = partial(CampusFiles, directory=str(dist))
    try:
        server = CampusServer(("127.0.0.1", 5179), handler)
    except OSError:
        # Another copy or an unrelated process may already own this port.
        server = CampusServer(("127.0.0.1", 0), handler)
    with server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"校园漫游已启动，请保持此窗口开启。\n{url}\n按 Ctrl+C 结束服务。", flush=True)
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
