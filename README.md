# الميمورايزر

تطبيق ويب (PWA) لحفظ أي نص: التكرار التراكمي، الإخفاء التدريجي، الاختبار، المراجعة المتباعدة، قصر الذاكرة، والتاجز مع خريطة المواضيع.

بيشتغل من غير نت بعد أول فتح، وكل البيانات بتتخزن على جهازك بس (IndexedDB).

## التشغيل محليًا

```
python -m http.server 5180 --directory .
```

وبعدها افتح http://localhost:5180

## ملخصات كورسيرا

في فولدر `content/coursera/` ملفات جاهزة بنفس شكل النسخة الاحتياطية، كل ملف فيه ملخصات موديول خلصته (كل ملخص قطعة، وكل جملة فيه جملة تحفظها).

عشان تضيفها على الموبايل: نزّل الملف، وبعدين من التطبيق افتح 💾 «نسخة» ← «استرجع من نسخة» ← اختار الملف ← «➕ ضيفها على اللي عندي». ده مش بيمسح أي حاجة عندك، ولو ضفت نفس الملف تاني مش هيتكرر.

- `ibm-data-engineering-m1.json`: IBM Introduction to Data Engineering، الموديول الأول (What is Data Engineering?)
- `ibm-data-engineering-m1-more.json`: IBM Introduction to Data Engineering، باقي دروس الموديول الأول (Specializations, Evolution, A Day in the Life)
- `ibm-data-engineering-m2.json`: IBM Introduction to Data Engineering، الموديول التاني (The Data Engineering Ecosystem)
- `ibm-data-engineering-m3-part1.json`: IBM Introduction to Data Engineering، أول درس في الموديول التالت (Data Platforms, Data Stores, and Security)
