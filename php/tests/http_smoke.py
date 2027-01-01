"""HTTP integration smoke test for local PHP, with synthetic test data only."""
import http.cookiejar, json, os, re, socket, subprocess, tempfile, time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPCookieProcessor, Request

root=Path(__file__).resolve().parents[2]
with socket.socket() as s:
    s.bind(('127.0.0.1',0))
    port=s.getsockname()[1]
base=f'http://127.0.0.1:{port}'
with tempfile.TemporaryDirectory() as storage:
    env=dict(os.environ,HOME_PHP_ORIGIN=base,HOME_PHP_STORAGE=storage)
    with subprocess.Popen(['php','-S',f'127.0.0.1:{port}','-t','php/public'],cwd=root,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL) as process:
        try:
            jar=http.cookiejar.CookieJar()
            browser=build_opener(HTTPCookieProcessor(jar))
            def get(path='/'):
                return browser.open(base+path,timeout=5).read().decode()
            for _ in range(50):
                try:
                    page=get(); break
                except (URLError,ConnectionError):
                    time.sleep(.1)
            else: raise RuntimeError('PHP did not start')
            def token(page):
                return re.search(r'name="csrf" value="([a-f0-9]+)"',page).group(1)
            def post(path, data, origin=base, status=200):
                try:
                    r=browser.open(Request(base+path,data=urlencode(data).encode(),headers={'Origin':origin}),timeout=5)
                    assert r.status==status,(r.status,status)
                    return r.read().decode()
                except HTTPError as e:
                    if e.code!=status: raise
                    return e.read().decode()
            assert 'Configura tu hogar local' in page
            t=token(page)
            post('/',{'action':'setup','csrf':'bad'},status=403)
            page=post('/',{'action':'setup','csrf':t,'name':'Casa de pruebas','password':'password local 123','confirm':'password local 123'})
            assert 'Casa de pruebas' in page
            page=get('/?page=tasks')
            t=token(page)
            post('/?page=tasks',{'action':'create','csrf':t,'data[title]':'No permitido'},origin='https://example.invalid',status=403)
            page=post('/?page=tasks',{'action':'create','csrf':t,'data[title]':'Tarea <segura>','data[person]':'Familia'})
            assert 'Tarea &lt;segura&gt;' in page and 'No permitido' not in page
            page=get('/?page=settings');t=token(page)
            doc=json.loads(post('/?page=settings',{'action':'export','csrf':t}))
            assert doc['items'][0]['data']['title']=='Tarea <segura>'
            page=post('/',{'action':'logout','csrf':t})
            assert 'Entrar al hogar local' in page
            post('/?page=tasks',{'action':'create','csrf':token(page),'data[title]':'No autorizado'},status=401)
            page=post('/',{'action':'login','csrf':token(page),'password':'password local 123'})
            assert 'Casa de pruebas' in page
            assert 'Tarea &lt;segura&gt;' in get('/?page=tasks')
            css=get('/?asset=style');assert 'body' in css
            print('PHP HTTP smoke passed.')
        finally:
            process.terminate();process.wait(timeout=5)
