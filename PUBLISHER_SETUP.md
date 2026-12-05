# إعداد خدمة نشر تقرير المدير تلقائيًا

هذه الخدمة منفصلة عن صفحة GitHub Pages. ملف `publisher-worker.js` هو كود الخدمة فقط، ولا يحتوي على أي مفاتيح أو كلمات مرور.

## ما الذي ستفعله الخدمة؟
- تسمح بتسجيل الدخول إلى GitHub والتحقق من حساب `engabirbadr`.
- تحتفظ بمفتاح النشر داخل Cloudflare Worker Secret، وليس في كود الموقع أو المتصفح.
- تستقبل تقرير العقود من التطبيق وتنشر `manager-report.json` في هذا المستودع.
- لا تمنح صفحة المدير أي صلاحية تعديل.

## الإعداد الأولي (مرة واحدة)
1. أنشئي Worker باسم `mwri-canal-publisher` في Cloudflare.
2. انسخي محتوى `publisher-worker.js` كاملًا إلى محرر الكود في Worker ثم Deploy.
3. بعد ظهور رابط Worker من نوع `https://mwri-canal-publisher.<subdomain>.workers.dev`، أنشئي GitHub OAuth App:
   - Homepage URL: `https://engabirbadr.github.io/mwri-canal-cleaning-reports/`
   - Authorization callback URL: رابط Worker متبوعًا بـ `/auth/callback`
   - لا تطلبي صلاحية مستودعات GitHub في OAuth؛ الخدمة تحتاج فقط قراءة هوية الحساب للتحقق منه.
4. أضيفي القيم التالية إلى Settings > Variables and Secrets في Worker، وكلها من النوع Secret:
   - `GITHUB_OAUTH_CLIENT_ID`
   - `GITHUB_OAUTH_CLIENT_SECRET`
   - `GITHUB_REPO_TOKEN` (Fine-grained token مقصور على `mwri-canal-cleaning-reports` وبصلاحية Contents: Read and write)
5. بعد اكتمال ذلك، يُربط التطبيق بعنوان Worker. يسجّل المستخدم الدخول إلى GitHub مرة واحدة في كل متصفح/جهاز؛ ثم يستخدم التطبيق جلسة محلية مؤقتة للنشر التلقائي. تنتهي الجلسة بعد 30 يومًا.

**مهم:** لا تضعي أي قيمة سرية في هذا المستودع أو في صفحة GitHub Pages. لا ترسلي أي مفتاح أو سر في المحادثة.
