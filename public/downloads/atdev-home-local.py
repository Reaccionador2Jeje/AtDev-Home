#!/usr/bin/env python3
"""AtDev Home local network observations. Linux, Python 3, no root."""
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, HTTPServer
from ipaddress import IPv4Address, IPv4Network, IPv4Interface
from urllib.parse import parse_qs
from pathlib import Path
import html
import json
import secrets
import subprocess
import time
import webbrowser

PRIVATE = tuple(IPv4Network(n) for n in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16'))
STATES = {'REACHABLE','STALE','DELAY','PROBE','PERMANENT','NOARP'}

def ip_json(*args):
    return json.loads(subprocess.check_output(['ip','-j','-4',*args], timeout=5))

def local_network():
    # Reject VPN, virtual, or ambiguous defaults. Select a physical interface.
    routes = sorted(ip_json('route','show','default'), key=lambda r:r.get('metric',0))
    for route in routes:
        dev = route.get('dev','')
        if not dev or '/' in dev or not Path('/sys/class/net',dev,'device').exists():
            continue
        try:
            gateway = IPv4Address(route['gateway'])
        except (ValueError, KeyError):
            continue
        for info in ip_json('addr','show','dev',dev):
            for addr in info.get('addr_info',[]):
                interface = IPv4Interface(f"{addr['local']}/{addr['prefixlen']}")
                net = interface.network
                if net.prefixlen<=30 and any(net.subnet_of(p) for p in PRIVATE) and gateway in net and gateway!=interface.ip and gateway not in (net.network_address,net.broadcast_address):
                    return dev, interface.ip, gateway, net
    raise ValueError('No encontré una red IPv4 privada en una interfaz física. Conéctate al Wi-Fi o Ethernet de tu hogar.')

def report(refresh=False):
    dev, local, gateway, net = local_network()
    if refresh:
        if net.prefixlen<24:
            raise ValueError('La red tiene más de 254 direcciones. Usa la lectura pasiva.')
        # One ICMP echo per address on the directly attached private subnet.
        # No ports, passwords, router logins, or public IPs.
        def ping(host):
            try:
                subprocess.run(['ping','-n','-I',dev,'-c','1','-W','1',str(host)],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3)
            except subprocess.TimeoutExpired:
                pass
        hosts = [h for h in net.hosts() if h!=local]
        with ThreadPoolExecutor(max_workers=12) as pool:
            list(pool.map(ping,hosts))
        # Reject a changed connection during discovery.
        if local_network()!=(dev,local,gateway,net):
            raise ValueError('La conexión cambió durante la búsqueda. Vuelve a intentarlo.')
    devices = {str(local):'LOCAL'}
    for row in ip_json('neigh','show','dev',dev):
        try:
            address = IPv4Address(row['dst'])
        except (KeyError,ValueError):
            continue
        state = row.get('state',[])
        if isinstance(state,str):
            state = [state]
        valid = next((x for x in state if x in STATES),None)
        if valid and address in net and address not in (local,net.network_address,net.broadcast_address):
            devices[str(address)] = valid
    entries = sorted(devices.items(),key=lambda pair:(pair[0]!=str(local),pair[0]!=str(gateway),int(IPv4Address(pair[0]))))[:254]
    return {'schema':1,'mode':'refresh' if refresh else 'passive','network':str(net),'gateway':str(gateway),
            'local':str(local),'observedAt':int(time.time()),'devices':[{'ip':ip,'state':state} for ip,state in entries]}

if __name__=='__main__':
    token=secrets.token_urlsafe(32)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):
            pass
        def allowed(self):
            return self.headers.get('Host')==f'127.0.0.1:{self.server.server_port}'
        def send(self,body,typ='text/html; charset=utf-8',status=200,download=False):
            self.send_response(status)
            self.send_header('Content-Type',typ)
            self.send_header('Cache-Control','no-store')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
            self.send_header('Referrer-Policy','no-referrer')
            if download:
                self.send_header('Content-Disposition','attachment; filename="atdev-home-red.json"')
            self.end_headers()
            self.wfile.write(body.encode('utf-8'))
        def page(self,error=''):
            self.send(f"""<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>AtDev Home - Detector local</title><style>body{{font:16px Arial,sans-serif;max-width:680px;margin:40px auto;padding:0 20px;color:#233549}}h1{{border-bottom:3px solid #315c83;padding-bottom:12px}}button{{padding:10px 15px;margin:8px 0;background:#e7eef5;border:1px solid #315c83;color:#17324e;cursor:pointer}}p{{line-height:1.5}}.error{{color:#a20}}</style><h1>AtDev Home / Red local</h1><p>Consulta los equipos visibles desde tu PC. No se solicitan contraseñas y nada se envía a Internet.</p><p class="error">{html.escape(error)}</p><form method="post" action="/report"><input type="hidden" name="token" value="{token}"><button name="mode" value="passive">Descargar lista de vecinos conocidos</button></form><h2>Actualizar detección</h2><p>Envía un ping a cada dirección de tu red IPv4 privada local (máximo 254). Puede tardar unos segundos. Los equipos dormidos o aislados pueden no aparecer.</p><form method="post" action="/report"><input type="hidden" name="token" value="{token}"><label><input type="checkbox" name="consent" value="yes" required> Soy el propietario o tengo autorización para revisar esta red.</label><br><button name="mode" value="refresh">Buscar y descargar lista</button></form><p>Importa el archivo JSON descargado en «Dirección y red del hogar» de AtDev Home. Cierra esta ventana y pulsa Ctrl+C en la terminal cuando termines.</p></html>""")
        def do_GET(self):
            if not self.allowed() or self.path!='/':
                return self.send('No encontrado.',status=404)
            self.page()
        def do_POST(self):
            if not self.allowed() or self.path!='/report' or self.headers.get('Origin')!=f'http://127.0.0.1:{self.server.server_port}':
                return self.send('No autorizado.',status=403)
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=2048:
                    raise ValueError('Solicitud no válida.')
                data=parse_qs(self.rfile.read(size).decode())
                if data.get('token')!=[token] or data.get('mode') not in (['passive'],['refresh']):
                    return self.send('No autorizado.',status=403)
                refresh=data['mode']==['refresh']
                if refresh and data.get('consent')!=['yes']:
                    raise ValueError('Se requiere autorización para buscar equipos.')
                result=report(refresh)
                self.send(json.dumps(result,ensure_ascii=False),'application/json',download=True)
            except (OSError,ValueError,subprocess.SubprocessError) as exc:
                self.page(str(exc))
    with HTTPServer(('127.0.0.1',0),Handler) as server:
        url=f'http://127.0.0.1:{server.server_port}/'
        print('AtDev Home: '+url+' (Ctrl+C para cerrar)',flush=True)
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
