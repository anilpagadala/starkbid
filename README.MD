
# ⚡ **StarkBid - Auction Platform**

**StarkBid** is a modern, full-stack auction platform built using the **MERN** stack. It enables users to:

- Register and manage their accounts  
- List products for auction  
- Place bids in real time  
- Receive auction updates and notifications via email  

The frontend is styled with **TailwindCSS** and powered by **React + Vite** for exceptional performance.

---

## 🖼️ **Screenshots**

<img src="./SAMPLESCREENS/profile.png" width="650" /><br>
### **Profile page**<br><br>
<img src="./SAMPLESCREENS/myauction.png" width="650" /><br>
### **My Auctions**<br><br>
<img src="./SAMPLESCREENS/Bids.png" width="650" /><br>
### **All Auctions**<br><br> 

---

## 🛠️ **Tech Stack**

### Frontend
- **React.js** (Vite)
- **TailwindCSS**
- **Axios**
- **React Router**

### Backend
- **Node.js + Express**
- **MongoDB + Mongoose**
- **JWT Authentication**
- **Cloudinary** (Image Upload)
- **NodeMailer** (Email Service)

---

## 🚀 **Features**

- 🔐 Secure user authentication (**JWT + Cookies**)  
- 🖼️ Product image uploads using **Cloudinary**  
- 📩 Email notifications via **NodeMailer**  
- ⏳ Real-time auction countdown timers  
- 📊 Comprehensive user dashboard for managing bids and listings  
- 🧑‍⚖️ Admin dashboard for auction verification and control  

---

## 📂 **Project Structure**

```
📦 starkbid
┣ 📂 backend
┃ ┣ 📂 automation          -> Cron jobs (e.g., endedAuctionCron.js)
┃ ┣ 📂 config              -> Environment configurations
┃ ┣ 📂 controllers         -> Route logic (e.g., userController.js)
┃ ┣ 📂 database            -> DB connection file
┃ ┣ 📂 middlewares         -> Error handling, async utilities
┃ ┣ 📂 models              -> Mongoose models
┃ ┣ 📂 router              -> API route handlers
┃ ┣ 📂 utils               -> Utilities (jwtToken.js, sendEmail.js)
┃ ┣ 📄 app.js              -> Main Express application setup
┃ ┣ 📄 server.js           -> Backend entry point
┣ 📂 frontend
┃ ┣ 📂 public              -> Static assets
┃ ┣ 📂 src
┃ ┃ ┣ 📂 assets            -> Images/icons
┃ ┃ ┣ 📂 components        -> Reusable UI components
┃ ┃ ┣ 📂 pages             -> Page-level components
┃ ┃ ┣ 📂 store             -> Redux slices
┃ ┃ ┣ 📂 utils             -> Axios instance, helpers
┃ ┃ ┣ 📄 App.jsx
┃ ┃ ┣ 📄 main.jsx
┃ ┣ 📄 index.html
┃ ┣ 📄 tailwind.config.js
┃ ┣ 📄 vite.config.js
┃ ┗ 📄 package.json

```

---

## ⚙️ **Project Setup**

### Clone the Repository

```bash
git clone https://github.com/anilpagadala/starkbid.git
cd starkbid
```

### Backend Setup

```bash
cd backend
npm install
```

### Create `.env` file in `backend`:

```env
PORT=5000
MONGO_URI=your_mongodb_connection_string

JWT_SECRET_KEY=auction_secret_123
JWT_EXPIRE=7d
COOKIE_EXPIRE=7

CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SERVICE=gmail
SMTP_MAIL=your_email@gmail.com
SMTP_PASSWORD=your_app_password
ADMIN_EMAIL=your_email@gmail.com

FRONTEND_URL=http://localhost:5173
```

### Frontend Setup

```bash
cd ../frontend
npm install
```

---

## 🚀 **Starting the Application**

✅ Setup complete!  

👉 Now open **two terminal tabs**:

### 1️⃣ Backend:

```bash
cd starkbid/backend
npm start
```

### 2️⃣ Frontend:

```bash
cd starkbid/frontend
npm run dev
```


