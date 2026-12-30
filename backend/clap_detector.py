"""Local double-clap detection. No recording, model or network dependency."""
import math


class DoubleClap:
    def __init__(self):
        self.floor = .002
        self.transient = None
        self.too_long = False
        self.first = None
        self.last_trigger = -10000

    def feed(self, samples, now_ms):
        if not samples:
            return False
        rms = math.sqrt(sum(x*x for x in samples)/len(samples))
        peak = max(abs(x) for x in samples)
        changes = sum((samples[i]-samples[i-1])**2 for i in range(1,len(samples)))
        hf = changes / max(sum(x*x for x in samples), 1e-12)
        noisy = rms > max(.045, self.floor*7) and peak > .15 and hf > .3
        if noisy:
            if self.transient is None:
                self.transient = now_ms
                self.too_long = False
            if now_ms-self.transient > 100:
                self.too_long = True
            return False
        self.floor = min(.02, .98*self.floor + .02*rms)
        if self.transient is None:
            return False
        began, valid = self.transient, not self.too_long and now_ms-self.transient <= 120
        self.transient = None
        if not valid or now_ms-self.last_trigger < 2500:
            self.first = None
            return False
        if self.first is not None and 180 <= began-self.first <= 750:
            self.first = None
            self.last_trigger = now_ms
            return True
        self.first = began
        return False
