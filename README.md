# 🐾 PawLink

**PawLink** is a full-stack mobile pet adoption and rehoming platform built with **Expo (React Native)**, **TypeScript**, **Firebase Authentication**, and **Supabase (PostgreSQL, Storage, & Edge Functions)**. It connects pet seekers with pet owners through verified listings, real-time messaging, structured adoption requests, and an integrated admin moderation suite.

---

## ✨ Key Features

* **Authentication & User Profiles:** Email/password and native Google Sign-In powered by Firebase Authentication, synced with Supabase user profiles (`src/services/authService.ts`, `src/context/AuthContext.tsx`).
* **Pet Discovery & Favorites:** Browse adoptable pets on the home feed (`home.tsx`), search/filter via `explore.tsx`, inspect detailed pet profiles (`pet-profile.tsx`), and bookmark favorites (`FavoritesContext.tsx`).
* **Pet Listings & AI Photo Verification:** Create and manage pet listings (`add-pet.tsx`, `edit-pet.tsx`, `my-pet-listings.tsx`) backed by Supabase Storage and the `verify-pet-photo` Edge Function.
* **Adoption Workflow:** Submit structured adoption applications (`adoption-request.tsx`), review incoming requests as an owner (`adoption-management.tsx`), and track application statuses (`my-adoption-requests.tsx`).
* **Real-Time Messaging & Notifications:** Direct adopter-to-owner chat (`messages.tsx`, `chat.tsx`) and live in-app toast/history notifications (`NotificationToastProvider.tsx`, `notification.tsx`).
* **Safety & Admin Moderation:** User reporting (`report-pet.tsx`, `my-reports.tsx`) and administrator dashboards (`src/app/admin/`) to review listings, manage users, and resolve reports.

---

## 🛠️ Tech Stack

* **Frontend Framework:** Expo SDK / React Native + Expo Router (file-based routing under `src/app/`)
* **Language & Styling:** TypeScript, NativeWind / Tailwind CSS (`global.css`), custom theme hooks (`src/constants/theme.ts`, `src/hooks/use-theme.ts`)
* **Authentication:** Firebase Auth (`src/services/firebaseConfig.ts`)
* **Backend & Database:** Supabase PostgreSQL, Supabase Storage, and Deno Edge Functions (`supabase/functions/verify-pet-photo/`)
* **Build & Dev Tooling:** EAS Build (`eas.json`) & Expo Dev Client

---

## 📱 Quick Start: Using the Prebuilt Development APK

Because PawLink uses native modules (such as native Google Sign-In), **standard Expo Go will not work** for full authentication testing. Instead of building the native Android binary from scratch, you can install the prebuilt **PawLink Development Build (`.apk`)** and connect it directly to your local Metro server.

> **For Maintainers (Hosting the Large `.apk`):** Because `.apk` files exceed standard Git file limits, upload the development `.apk` to **GitHub Releases** (recommended) or **Google Drive / EAS Build Dashboard** and paste the download link below so contributors can grab it easily.

* **Download Development APK:** `(https://drive.google.com/file/d/1sdM63gVapefpDPru1Uvwfga98PaykZK6/view?usp=sharing)` *(or download from your EAS Build dashboard)*

### How to Install & Run with the Prebuilt APK

1. **Install the APK on your Android Device or Emulator:**
   * **On a Physical Android Device:** Download the `.apk` file onto your phone, open it, and allow **"Install from Unknown Sources"** when prompted.
   * **On an Android Emulator / via ADB:** Drag and drop the `.apk` onto the running emulator window, or run:
     ```bash
     adb install path/to/pawlink-dev.apk
     ```
2. **Clone & Set Up the Repo Locally** (follow Steps 1–3 in **Local Development Setup** below to install dependencies and create your `.env` file).
3. **Start the Local Metro Development Server:**
   ```bash
   npx expo start --dev-client -c
   ```
4. **Connect the Installed App:**
   * Ensure your computer and Android device are on the **same Wi-Fi network** (or connected via USB with `adb reverse tcp:8081 tcp:8081`).
   * Open the **PawLink** development app on your phone/emulator and scan the QR code (or enter the `exp://...` URL) shown in your terminal.

---

## 📋 Prerequisites (Full Local Setup)

If you are setting up the full development environment from scratch, make sure you have:

1. **Node.js (LTS v18 or v20+)** and **npm**
2. **Git**
3. **Android Studio** (with Android SDK & Emulator) or a physical Android device with USB debugging enabled
4. **Cloud Accounts (free tiers work):**
   * A [Firebase](https://console.firebase.google.com/) project with **Authentication** enabled (Email/Password and Google Sign-In).
   * A [Supabase](https://supabase.com/dashboard) project with database tables, storage buckets, and Row Level Security (RLS) policies configured (see [`ERD.md`](./ERD.md)).

---

## 🚀 Local Development Setup

### 1. Clone the Repository

```bash
git clone https://github.com/bleuinlei/pawlink.git
cd pawlink
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the root directory (`pawlink/.env`). **Never commit `.env` to Git** (it is already ignored in `.gitignore`).

Copy the template below and replace the placeholders with your own Firebase and Supabase project credentials:

```env
# Firebase Configuration (Project Settings > General > Your apps > Web app)
EXPO_PUBLIC_FIREBASE_API_KEY=your_firebase_web_api_key
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
EXPO_PUBLIC_FIREBASE_PROJECT_ID=your-project-id
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=your_messaging_sender_id
EXPO_PUBLIC_FIREBASE_APP_ID=1:your_sender_id:web:your_web_app_id

# Supabase Configuration (Project Settings > API)
EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_or_publishable_key
```

> **Note:** Every client-side environment variable in Expo must keep the `EXPO_PUBLIC_` prefix so Metro bundles it into `process.env`.

### 4. Configure Firebase & Google Sign-In

1. In **Firebase Console > Authentication > Sign-in method**, enable **Email/Password** and **Google**.
2. In **Google Cloud Console > APIs & Services > Credentials**, ensure your Firebase Browser/Web API key allows **Identity Toolkit API** (and **Token Service API** if restricted).
3. If building your own Android development client (`com.adoption.pawlink`), register your debug SHA-1 fingerprint in **Firebase Console > Project Settings > Android App** and place `google-services.json` in the project root (gitignored).

### 5. Configure Supabase Backend

1. Create the core tables (`users`, `pets`, `favorites`, `adoption_requests`, `conversations`, `messages`, `notifications`, `reports`) in your Supabase PostgreSQL database—refer to [`ERD.md`](./ERD.md) for table schemas and relationships.
2. Create storage buckets for pet photos and user avatars, and configure Row Level Security (RLS) policies for `authenticated` users.
3. *(Optional)* Deploy the pet photo verification Edge Function:
   ```bash
   npx supabase functions deploy verify-pet-photo
   ```

---

## ▶️ Building & Running Without a Prebuilt APK

If you do not have the prebuilt development `.apk` and want to compile it yourself:

```bash
# Option 1: Build and run locally on a connected Android device/emulator
npx expo run:android

# Option 2: Build a cloud development APK via EAS (eas.json)
npx eas-cli build --profile development --platform android
```

Once installed, start the dev server anytime with:

```bash
npx expo start --dev-client -c
```

---

## 📁 Project Structure

```text
pawlink/
├── assets/                   # App icons, splash screens, tab icons, and sample images
├── scripts/                  # Project utility scripts
├── src/
│   ├── app/                  # Expo Router file-based screens
│   │   ├── admin/            # Admin dashboard, manage-pets, manage-users, reports
│   │   ├── _layout.tsx       # Root navigation & context providers
│   │   ├── index.tsx         # Entry / authentication landing screen
│   │   ├── home.tsx          # Main pet discovery feed
│   │   ├── explore.tsx       # Search & filter pets
│   │   ├── pet-profile.tsx   # Detailed pet view, favorites, adoption & report triggers
│   │   ├── add-pet.tsx       # Create pet listing
│   │   ├── edit-pet.tsx      # Edit pet listing
│   │   ├── messages.tsx      # Conversations inbox
│   │   ├── chat.tsx          # Real-time 1-on-1 chat screen
│   │   └── ...               # Profile, settings, favorites, adoption & report screens
│   ├── components/           # Reusable UI components, AppChrome, NotificationToastProvider
│   ├── constants/            # Theme tokens and color palettes (theme.ts)
│   ├── context/              # Global React Contexts (AuthContext, FavoritesContext)
│   ├── hooks/                # Custom hooks (use-theme, use-color-scheme)
│   ├── services/             # Firebase config, Auth service, and Supabase client/types
│   └── utils/                # Navigation & helper utilities
├── supabase/
│   ├── config.jsonc          # Supabase local CLI configuration
│   └── functions/            # Supabase Edge Functions (verify-pet-photo)
├── app.json                  # Expo app configuration
├── eas.json                  # EAS Build profiles
├── ERD.md                    # Database Entity-Relationship Diagram & schema docs
└── package.json              # Dependencies and scripts
```

---

## 🔧 Troubleshooting

| Issue | Solution |
| :--- | :--- |
| **`auth/api-key-not-valid` or Firebase config error** | Verify `EXPO_PUBLIC_FIREBASE_API_KEY` in `.env` starts with `AIzaSy...` (no extra characters or quotes), check that **Identity Toolkit API** is allowed on the key in Google Cloud Console, and restart Metro with `npx expo start --dev-client -c`. |
| **Environment variables return `undefined`** | Ensure every key in `.env` starts with `EXPO_PUBLIC_` and restart Expo with `-c` to clear the Metro cache. |
| **Permission denied on Supabase queries/uploads** | Confirm your user is signed in, check that RLS policies exist on the target Supabase table/bucket for the `authenticated` role, and verify `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. |
| **Native Google Sign-In fails in Expo Go** | Native Google Sign-In requires custom native code. Install the prebuilt development `.apk` or build via `npx expo run:android`, then launch with `npx expo start --dev-client`. |

---

## 📄 License

This project is licensed under the terms specified in the [`LICENSE`](./LICENSE) file.
