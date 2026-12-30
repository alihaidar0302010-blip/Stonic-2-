import argparse, json, sys, time
p=argparse.ArgumentParser();p.add_argument('--packages');p.add_argument('--model');p.add_argument('--name',default='hey stonic');p.add_argument('--wav');p.add_argument('--parent',type=int);p.add_argument('--clap',action='store_true');p.add_argument('--no-word',action='store_true');a=p.parse_args()
sys.path.insert(0,a.packages)
def emit(kind,**kwargs): print(json.dumps({'type':kind,**kwargs}),flush=True)
try:
    import os, array
    sys.path.insert(0,os.path.dirname(__file__))
    from clap_detector import DoubleClap
    clap=DoubleClap()
    if not a.no_word:
        from vosk import Model, KaldiRecognizer, SetLogLevel
        SetLogLevel(-1); model=Model(a.model); rec=KaldiRecognizer(model,16000)
    last=0;clap_clock=0
    def feed(data):
        global last,clap_clock
        if a.clap:
            pcm=array.array('h',data);samples=[x/32768.0 for x in pcm]
            clap_clock+=len(samples)/16
            if clap.feed(samples,clap_clock): emit('wake',text='double clap',source='clap')
        if a.no_word: return
        final=rec.AcceptWaveform(data);result=json.loads(rec.Result() if final else rec.PartialResult());text=result.get('text',result.get('partial','')).lower()
        aliases=[a.name.lower(),'hey sonic','hey stonic','hi stonic','hey stony']
        if any(term in text for term in aliases) and time.time()-last>4:
            last=time.time();emit('wake',text=text);rec.Reset()
    if a.wav:
        import wave
        with wave.open(a.wav,'rb') as f:
            if f.getframerate()!=16000 or f.getnchannels()!=1 or f.getsampwidth()!=2: raise ValueError('Use 16 kHz mono PCM16 WAV.')
            while True:
                b=f.readframes(320)
                if not b: break
                feed(b)
        emit('complete')
    else:
        import sounddevice as sd, queue
        import ctypes
        kernel=ctypes.windll.kernel32
        kernel.OpenProcess.restype=ctypes.c_void_p
        kernel.WaitForSingleObject.argtypes=[ctypes.c_void_p,ctypes.c_uint32]
        parent=kernel.OpenProcess(0x100000,False,a.parent) if a.parent else None
        if a.parent and not parent: raise RuntimeError('The Stonic parent process is unavailable.')
        chunks=queue.Queue(maxsize=32)
        def callback(data,frames,timing,status):
            try: chunks.put_nowait(bytes(data))
            except queue.Full: pass
        with sd.RawInputStream(samplerate=16000,blocksize=320,dtype='int16',channels=1,callback=callback):
            emit('ready')
            while True:
                if parent and kernel.WaitForSingleObject(parent,0)!=258: break
                try: feed(chunks.get(timeout=2))
                except queue.Empty: pass
except Exception as e:
    emit('error',message=str(e));sys.exit(1)
