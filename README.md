<div align="center">
 
# 🍽️ IIITL Mess Portal
 
**Mess coupons, payments and meal check-ins for IIIT Lucknow, in one place.**
 
[![Open Live App](https://img.shields.io/badge/Open_Live_App-1990FF?style=for-the-badge&logo=googlechrome&logoColor=white)](https://iiitl-mess-portal.onrender.com/)
 
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-404D59?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?logo=mongodb&logoColor=white)
![Razorpay](https://img.shields.io/badge/Razorpay-3395FF?logo=razorpay&logoColor=white)
![License](https://img.shields.io/badge/License-ISC-blue)
 
</div>
 
---
 
## 🤔 Why
 
IIITL Mess Portal replaces manual mess workflows with online meal selection, Razorpay payments and QR check-ins.
 
## ✨ Features
 
| 🎓 Students | 🛠️ Admins |
| --- | --- |
| 🔐 Sign in with Google | 📷 Scan QR passes at the counter |
| 📅 View the weekly menu and timings | 📊 See meal demand for this and next week |
| 🛒 Buy weekly coupons online | 📝 Update menu, timings and prices |
| 🤖 Pick meals with Gemini AI | 💬 Review daily dish ratings |
| 📱 Show your QR pass and history | 🔄 Run the weekly coupon rollover |
| ⭐ Rate dishes and get reminders | 📧 Send reminder emails |
 
## 🍛 How a meal works
 
**Sign in** → **Buy coupons** → **Show QR** → **Get scanned** → **Enjoy your meal**
 
## ⚙️ Architecture
 
```text
                 ┌─────────────────────────┐
                 │     React Frontend      │
                 └────────────┬────────────┘
                              │
                              ▼
                 ┌─────────────────────────┐
                 │    Express / Node.js    │
                 │                         │
                 │ Sign-in · Menu · Admin  │
                 │ Student services · AI   │
                 └──────┬───────────┬──────┘
                        │           │
              ┌─────────┘           └─────────┐
              ▼                               ▼
     ┌──────────────────┐          ┌────────────────────┐
     │     MongoDB      │          │ External Services  │
     │                  │          │                    │
     │ App data         │          │ Google · Gemini    │
     │ Sessions         │          │ Razorpay · Email   │
     └──────────────────┘          └────────────────────┘
```
 
## 🛠️ Run locally
 
<details>
<summary><b>Local setup</b></summary>
 
```bash
git clone https://github.com/algoAkshay/IIITL-Mess-Portal.git
cd IIITL-Mess-Portal
```
 
Create `config/config.env`:
 
```env
PORT=4000
FRONTEND=http://localhost:3000
MONGO_URI=your_mongodb_connection_string
SESSION_SECRET=your_session_secret
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
CALLBACK_URL=http://localhost:4000/api/auth/google/callback
PAY_ID=your_razorpay_key_id
PAY_SECRET=your_razorpay_key_secret
RAZORPAY_WEBHOOK_SECRET=your_razorpay_webhook_secret
GEMINI_API_KEY=your_gemini_api_key
ADMIN=admin@example.com
SCANNERS=scanner@example.com
MAIL_HOST=smtp.example.com
MAIL_PORT=587
MAIL_USER=your_mail_user
MAIL_PASS=your_mail_password
MAIL_FROM=noreply@example.com
```
 
```bash
npm install    # also builds the frontend
npm start      # http://localhost:4000
```
 
</details>
 
## 📄 License
 
[ISC](LICENSE)
 
