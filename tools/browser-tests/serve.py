import sys, functools
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
class Server(ThreadingHTTPServer):
    request_queue_size = 256   # the default (5) drops connections when several test phones load at once
    daemon_threads = True
class H(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
Server(("", 8000), functools.partial(H, directory=sys.argv[1])).serve_forever()
