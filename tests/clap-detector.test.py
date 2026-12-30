import os,sys,random,math,unittest
sys.path.insert(0,os.path.join(os.path.dirname(__file__),'..','backend'))
from clap_detector import DoubleClap

class ClapTests(unittest.TestCase):
    def setUp(self):
        rng=random.Random(13)
        self.impulse=[rng.uniform(-.9,.9)*(1-i/320) for i in range(320)]
        self.silence=[0.0]*320
        self.d=DoubleClap()
    def clap(self,t):
        self.d.feed(self.impulse,t)
        return self.d.feed(self.silence,t+20)
    def test_two_claps(self):
        self.assertFalse(self.clap(0));self.assertTrue(self.clap(400))
    def test_one_clap_and_slow_pair(self):
        self.assertFalse(self.clap(0));self.assertFalse(self.clap(1200))
    def test_refractory_period(self):
        self.clap(0);self.assertTrue(self.clap(400));self.assertFalse(self.clap(800));self.assertFalse(self.clap(1200))
    def test_long_noise_is_rejected(self):
        for t in range(0,500,20):self.assertFalse(self.d.feed(self.impulse,t))
        self.assertFalse(self.d.feed(self.silence,520));self.assertFalse(self.clap(900))
    def test_low_frequency_speech_like_signal(self):
        for t in range(0,2000,20):
            voiced=[.3*math.sin(2*math.pi*160*i/16000) for i in range(320)]
            self.assertFalse(self.d.feed(voiced,t))
    def test_quiet_noise_does_not_trigger(self):
        for t in range(0,2000,20):self.assertFalse(self.d.feed([x*.01 for x in self.impulse],t))
if __name__=='__main__':unittest.main()
