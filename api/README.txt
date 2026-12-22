LIORA HUB — BACKEND CONNECTION, STEP 1

WHAT THESE FILES DO
- api/health.js: checks that Vercel can reach Supabase and initialize Firebase Admin.
- api/member/profile.js: returns the signed-in member's own profile and wallet.
- api/member/link-firebase.js: securely links the signed-in Supabase member to the Firebase UID proven by a Firebase ID token.
- api/_lib/clients.js: server-only clients and shared authentication helpers.

IMPORTANT
1. These files belong in the ROOT of the existing GitHub repository. Merge the api folder and package.json into the existing repository. Do not replace or delete existing HTML pages.
2. Required Vercel environment variables (already configured according to the project setup):
   SUPABASE_URL
   SUPABASE_SERVICE_ROLE_KEY
   FIREBASE_SERVICE_ACCOUNT
3. Never put SUPABASE_SERVICE_ROLE_KEY or FIREBASE_SERVICE_ACCOUNT in HTML, JavaScript served to browsers, or GitHub.
4. Before the Firebase-link endpoint can work, run the SQL below in Supabase SQL Editor.
5. These endpoints are the backend foundation only. Registration, login, profile editing, admin approval and dashboard features will be connected in the next steps; do not consider them live yet.

SQL TO RUN IN SUPABASE

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS firebase_uid TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_firebase_uid_unique
ON public.profiles (firebase_uid)
WHERE firebase_uid IS NOT NULL;

REVOKE UPDATE (firebase_uid)
ON public.profiles
FROM anon, authenticated;

AFTER DEPLOYMENT
Open https://YOUR-DOMAIN/api/health
Expected result:
{"ok":true,"supabase":"connected","firebaseAdmin":"initialized"}
