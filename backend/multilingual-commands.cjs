'use strict';
// These anchored operational phrases canonicalize commands only. Payload text,
// quoted material, ordinary conversation and explanation requests are untouched.
const quantity={ek:1,aik:1,do:2,teen:3,char:4,chaar:4,panch:5,paanch:5,chhe:6,saat:7,aath:8,nau:9,das:10,pandrah:15,bees:20,tees:30,'ایک':1,'دو':2,'تین':3,'چار':4,'پانچ':5,'چھ':6,'سات':7,'آٹھ':8,'نو':9,'دس':10,'پندرہ':15,'بیس':20,'تیس':30,'एक':1,'दो':2,'तीन':3,'चार':4,'पांच':5,'पाँच':5,'छह':6,'सात':7,'आठ':8,'नौ':9,'दस':10,'पंद्रह':15,'बीस':20,'तीस':30};
function number(value){const text=String(value).replace(/[०-९]/g,c=>String(c.charCodeAt(0)-0x966)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660));return quantity[text.toLowerCase()]??(/^\d+(?:\.\d+)?$/.test(text)?Number(text):null);}
function duration(numberText,unit){const value=number(numberText);if(value===null)return null;const normalized=/^(?:sec|second|سیکنڈ|सेकंड|सेकण्ड)/i.test(unit)?'seconds':/^(?:hour|hr|ghant|گھنٹ|घंट)/i.test(unit)?'hours':/^(?:day|din|دن|दिन)/i.test(unit)?'days':'minutes';return{value,unit:normalized};}
const n='([\\p{N}]+(?:\\.[\\p{N}]+)?|'+Object.keys(quantity).join('|')+')',u='(minutes?|mins?|minut|minute|منٹ|मिनट|seconds?|secs?|second|سیکنڈ|सेकंड|hours?|hrs?|ghante?|ghanta|گھنٹہ|گھنٹے|घंटा|घंटे|दिन|دن|din|days?)';
function canonicalMultilingual(text){
 if(/^['"“‘]/.test(text)||/^(?:कैसे|क्यों|کیسے|کیوں|kese|kaise|kyun|how|why|explain)(?:\s|$)/u.test(text))return text;
 const clean=text.replace(/[.!?؟。।]+$/,'').trim();let m;
 // Natural relative reminders retain the original label in its language.
 const patterns=[
  new RegExp('^'+n+'\\s*'+u+'\\s+(?:baad|کے بعد|بعد|बाद)\\s+(?:(?:mujhe|مجھے|मुझे)\\s+)?(.+?)\\s+(?:ki\\s+)?(?:yaad dilao|yaad dilana|یاد دلاؤ|یاد دلانا|کی یاد دلاؤ|की याद दिलाना|याद दिलाओ|याद दिलाना)$','iu'),
  new RegExp('^(?:mujhe|مجھے|मुझे)\\s+'+n+'\\s*'+u+'\\s+(?:baad|کے بعد|بعد|बाद)\\s+(.+?)\\s+(?:ki\\s+)?(?:yaad dilao|yaad dilana|یاد دلاؤ|یاد دلانا|کی یاد دلاؤ|की याद दिलाना|याद दिलाओ|याद दिलाना)$','iu')
 ];
 for(const pattern of patterns)if((m=clean.match(pattern))){const d=duration(m[1],m[2]);if(d)return'Remind me to '+m[3]+' in '+d.value+' '+d.unit;}
 if((m=clean.match(new RegExp('^'+n+'\\s*'+u+'\\s+(?:ke liye|کے لیے|के लिए)\\s+(?:chup raho|khamosh raho|خاموش رہو|چپ رہو|चुप रहो|शांत रहो)$','iu')))){const d=duration(m[1],m[2]);if(d&&d.unit!=='days')return'Keep quiet for '+d.value+' '+d.unit;}
 if(/^(?:chup raho|khamosh raho|خاموش رہو|چپ رہو|चुप रहो|शांत रहो)$/iu.test(clean))return'Keep quiet';
 if(/^(?:ab bolo|bolna shuru karo|اب بولو|بولنا شروع کرو|अब बोलो|बोलना शुरू करो)$/iu.test(clean))return'Resume speaking';
 if(/^(?:meri files dikhao|files dikhao|میری فائلیں دکھاؤ|فائلیں دکھاؤ|मेरी फाइलें दिखाओ|फाइलें दिखाओ)$/iu.test(clean))return'List my files';
 if(/^(?:mere reminders dikhao|میرے ریمائنڈر دکھاؤ|मेरे रिमाइंडर दिखाओ)$/iu.test(clean))return'List my reminders';
 if(/^(?:kaam ka status|kaam hua|task ka status|کام کی حالت|کام مکمل ہوا|काम की स्थिति|काम पूरा हुआ)$/iu.test(clean))return'What is the task status?';
 if(/^(?:task dobara shuru karo|kaam dobara shuru karo|کام دوبارہ شروع کرو|ٹاسک دوبارہ شروع کرو|काम फिर शुरू करो|टास्क फिर शुरू करो)$/iu.test(clean))return'Resume the task';
 if(/^(?:task band karo|kaam rok do|ٹاسک بند کرو|کام روک دو|टास्क बंद करो|काम रोक दो)$/iu.test(clean))return'Stop the current task';
 if(/^(?:ise parho|isko parho|اسے پڑھو|اس کو پڑھو|इसे पढ़ो|इसको पढ़ो)$/iu.test(clean))return'Read it';
 if(/^(?:ise kholo|isko kholo|اسے کھولو|اس کو کھولو|इसे खोलो|इसको खोलो)$/iu.test(clean))return'Open it';
 if((m=clean.match(/^(?:yaad rakho|یاد رکھو|याद रखो)(?:\s+(?:ke|کہ|कि))?\s+([\s\S]+)$/iu)))return'Remember that '+m[1];
 if((m=clean.match(/^(?:open karo|kholo|کھولو|खोलो)\s+(.+)$/iu))||(m=clean.match(/^(.+?)\s+(?:open karo|khol do|kholo|کھولو|کھول دو|खोलो|खोल दो)$/iu))){const aliases={'یوٹیوب':'YouTube','यूट्यूब':'YouTube','گوگل':'Google','गूगल':'Google','سیٹنگز':'settings','سیٹنگ':'settings','सेटिंग्स':'settings','सेटिंग':'settings','ریویو':'review','रिव्यू':'review','گوڈ آئی':'God Eye','गॉड आई':'God Eye'};return'Open '+(aliases[m[1].toLowerCase()]||m[1]);}
 if((m=clean.match(/^(?:parho|پڑھو|पढ़ो)\s+(["“][^"”\r\n]+["”])$/iu))||(m=clean.match(/^(["“][^"”\r\n]+["”])\s+(?:parho|پڑھو|पढ़ो)$/iu)))return'Read '+m[1];
 if((m=clean.match(/^(?:youtube|یوٹیوب|यूट्यूब)\s+(?:par|پر|पर)\s+(.+?)\s+(?:search karo|talash karo|تلاش کرو|سرچ کرو|खोजो|सर्च करो)$/iu)))return'Search YouTube for '+m[1];
 return text;
}
module.exports={canonicalMultilingual,duration,number};
