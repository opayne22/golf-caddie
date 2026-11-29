import json,time,base64,sys,urllib.request,websocket
class B:
    def __init__(s):
        t=[x for x in json.load(urllib.request.urlopen("http://127.0.0.1:9333/json")) if x["type"]=="page"][0]
        s.ws=websocket.create_connection(t["webSocketDebuggerUrl"],timeout=60); s.i=0; s.errors=[]
        s.cmd("Page.enable"); s.cmd("Runtime.enable"); s.cmd("Network.enable"); s.cmd("Network.setCacheDisabled", cacheDisabled=True)
    def cmd(s,m,**p):
        s.i+=1; s.ws.send(json.dumps({"id":s.i,"method":m,"params":p}))
        while True:
            r=json.loads(s.ws.recv())
            if r.get("method")=="Runtime.exceptionThrown": s.errors.append(r["params"]["exceptionDetails"].get("exception",{}).get("description","exc")[:300])
            if r.get("method")=="Runtime.consoleAPICalled" and r["params"]["type"]=="error": s.errors.append(str(r["params"]["args"])[:300])
            if r.get("id")==s.i:
                if "error" in r: raise RuntimeError(r["error"])
                return r.get("result",{})
    def js(s,e):
        if "const " in e or "let " in e: e="{"+e+"}"
        r=s.cmd("Runtime.evaluate",expression=e,awaitPromise=True,returnByValue=True)
        if "exceptionDetails" in r: raise RuntimeError(str(r["exceptionDetails"])[:500])
        return r["result"].get("value")
    def nav(s,u,w=1.0): s.cmd("Page.navigate",url=u); time.sleep(w)
    def size(s,w,h,m=True,dark=False):
        s.cmd("Emulation.setDeviceMetricsOverride",width=w,height=h,deviceScaleFactor=2 if m else 1,mobile=m)
        s.cmd("Emulation.setEmulatedMedia",features=[{"name":"prefers-color-scheme","value":"dark" if dark else "light"}])
    def shot(s,path,full=False):
        p={"format":"png"}
        if full:
            cs=s.cmd("Page.getLayoutMetrics")["cssContentSize"]; p["clip"]={"x":0,"y":0,"width":cs["width"],"height":min(cs["height"],4000),"scale":1}; p["captureBeyondViewport"]=True
        open(path,"wb").write(base64.b64decode(s.cmd("Page.captureScreenshot",**p)["data"]))
    def wait(s,e,t=60):
        if getattr(s,"tid",None):
            import urllib.request as U; U.urlopen(f"http://127.0.0.1:9333/json/activate/{s.tid}").read()
        end=time.time()+t
        while time.time()<end:
            v=s.js(e)
            if v: return v
            time.sleep(.3)
        return None
