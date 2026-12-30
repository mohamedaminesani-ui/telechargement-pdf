import re, sys, pathlib
from playwright.sync_api import sync_playwright
B='http://localhost:8799'; O=pathlib.Path('/tmp/shots'); O.mkdir(exist_ok=True)
pdf=O/'Guide été.pdf'; pdf.write_bytes(b'%PDF-1.4\n'+b'x'*2500000+b'\n%%EOF')
pdf2=O/'v2.pdf'; pdf2.write_bytes(b'%PDF-1.4\nV2\n%%EOF')
bad=O/'faux.pdf'; bad.write_bytes(b'bonjour')
UA='Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36'
with sync_playwright() as p:
    b=p.chromium.launch(); c=b.new_context(viewport={'width':1200,'height':900}); a=c.new_page(); errs=[]
    a.on('pageerror',lambda e:errs.append(str(e)))
    assert c.request.get(B+'/api/docs').status==401
    a.goto(B+'/'); a.fill('[name=c]','code-de-test-1'); a.click('form button'); a.wait_for_selector('[name=f]')
    a.set_input_files('[name=f]',str(bad)); a.click('form button'); a.wait_for_function("document.querySelector('.err').textContent"); print('faux:',a.inner_text('.err'))
    a.set_input_files('[name=f]',str(pdf)); a.fill('[name=t]','Guide de démonstration'); a.fill('[name=d]','Document de test.'); a.click('form button')
    a.wait_for_selector('.kpi'); lien=a.input_value('.lien input'); slug=lien.split('/')[-1]; print(lien)
    with a.expect_download() as d: a.click('#png')
    d.value.save_as(O/'qr.png')
    with a.expect_download() as d: a.click('#svg')
    d.value.save_as(O/'qr.svg')
    # visiteurs
    for i,(path,loc) in enumerate([('/q/','fr-FR'),('/q/','ar-MA'),('/d/','en-US')]):
        v=b.new_context(user_agent=UA,locale=loc,viewport={'width':390,'height':780}); g=v.new_page(); g.goto(B+path+slug)
        g.screenshot(path=O/f'pub{i}.png')
        for _ in range(2):  # double clic = 1 seul
            with g.expect_download() as d: g.click('.btn')
            assert pathlib.Path(d.value.path()).read_bytes()==pdf.read_bytes(); n=d.value.suggested_filename
        v.close()
    print('nom:',n)
    r=c.request.get(B+'/t/'+slug,headers={'user-agent':'WhatsApp/2'}); assert r.status==200
    r=c.request.get(B+'/t/'+slug,headers={'range':'bytes=100-199'}); print(r.status,r.headers['content-range'],len(r.body()))
    a.reload(); a.wait_for_selector('.deux'); a.wait_for_timeout(500); print(a.inner_text('.kpi').replace('\n',' | '))
    a.screenshot(path=O/'adm.png',full_page=True)
    r=c.request.get(B+'/api/docs/1/csv?tz=0'); print(r.text())
    a.set_input_files('#rf',str(pdf2)); a.wait_for_selector('text=v2.pdf'); assert b'V2' in c.request.get(B+'/t/'+slug,headers={'user-agent':'curl'}).body()
    a.click('#ac'); a.wait_for_selector('text=Lien désactivé.'); assert c.request.get(B+'/t/'+slug).status==404
    a.click('#ac'); a.wait_for_selector('text=Désactiver le lien')
    # accès refusés
    assert c.request.delete(B+'/api/docs/1',headers={'origin':'https://evil.test'}).status==403
    n=b.new_context(); r=n.request.post(B+'/api/connexion',headers={'origin':B},data={'code':'mauvais-code'}); print('mauvais code',r.status)
    assert n.request.delete(B+'/api/docs/1',headers={'origin':B}).status==401
    a.set_viewport_size({'width':390,'height':800}); a.wait_for_selector('.kpi'); a.screenshot(path=O/'admm.png',full_page=True)
    print('débordement',a.evaluate('document.documentElement.scrollWidth')); a.goto(B+'/admin'); a.wait_for_selector('.doc'); a.screenshot(path=O/'liste.png')
    a.on('dialog',lambda d:d.accept()); a.click('.doc'); a.wait_for_selector('#rm'); a.click('#rm'); a.wait_for_selector('text=Nouveau PDF'); assert c.request.get(B+'/d/'+slug).status==404
    print('erreurs JS',errs)
