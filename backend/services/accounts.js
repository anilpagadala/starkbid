import { User } from "../models/userSchema.js";
import ErrorHandler from "../middlewares/error.js";
import { ownUser, publicUser } from "../presenters/publicData.js";

const emailCollation = { locale: "en", strength: 2 };
const matchingEmail = (email) => ({ email });

export async function ensureEmailAvailable(email) {
  if (await User.exists(matchingEmail(email)).collation(emailCollation)) {
    throw new ErrorHandler("An account already uses this email.", 409);
  }
}

export function registerAccount(input, image) {
  const {
    userName, email, password, phone, address, role,
    bankAccountNumber, bankAccountName, bankName, easypaisaAccountNumber, paypalEmail,
  } = input;
  if (!["Bidder", "Auctioneer"].includes(role)) {
    throw new ErrorHandler("This role is unavailable for registration.", 422);
  }
  return User.create({
    userName, email, normalizedEmail: email, password, phone, address, role,
    ...(image && { profileImage: { public_id: image.public_id, url: image.secure_url } }),
    ...(role === "Auctioneer" && {
      paymentMethods: {
        bankTransfer: { bankAccountNumber, bankAccountName, bankName },
        easypaisa: { easypaisaAccountNumber },
        paypal: { paypalEmail },
      },
    }),
  });
}

export function findAccounts(email, { password = false } = {}) {
  const query = User.find(matchingEmail(email)).collation(emailCollation).limit(2);
  return password ? query.select("+password +paymentMethods") : query.select("_id email credentialVersion");
}

export async function authenticate(email, password) {
  const users = await findAccounts(email, { password: true });
  const [user] = users;
  if (users.length !== 1 || !user.password || !await user.comparePassword(password)) {
    throw new ErrorHandler("Invalid credentials.", 401);
  }
  return user;
}

export async function updateProfile(user, input) {
  const changes = Object.fromEntries(
    ["userName", "phone", "address"].filter((key) => Object.hasOwn(input, key)).map((key) => [key, input[key]])
  );
  const updated = await User.findByIdAndUpdate(user._id, { $set: changes }, { returnDocument: "after", runValidators: true })
    .select("+paymentMethods");
  if (!updated) throw new ErrorHandler("Sign in to continue.", 401);
  return ownUser(updated);
}

export async function profile(user) {
  const account = user.role === "Auctioneer" ? await User.findById(user._id).select("+paymentMethods") : user;
  if (!account) throw new ErrorHandler("Sign in to continue.", 401);
  return ownUser(account);
}

export async function leaderboard() {
  const users = await User.aggregate([
    { $match: { $or: [{ moneySpent: { $gt: 0 } }, { moneySpentMinor: { $gt: 0 } }] } },
    { $project: { userName: 1, "profileImage.url": 1, auctionsWon: 1, moneySpent: 1, moneySpentMinor: 1,
      rankValue: { $cond: [{ $gt: ["$moneySpent", 0] }, "$moneySpent", { $divide: ["$moneySpentMinor", 100] }] } } },
    { $sort: { rankValue: -1, _id: 1 } },
  ]);
  return users.map(publicUser);
}

export async function changeProfileImage(user, image) {
  const updated = await User.findOneAndUpdate({
    _id: user._id,
    credentialVersion: user.credentialVersion ?? { $exists: false },
  }, image ? { $set: { profileImage: { public_id: image.public_id, url: image.secure_url } } } :
    { $unset: { profileImage: "" } },
  { returnDocument: "after", runValidators: true }).select("+paymentMethods");
  if (!updated) throw new ErrorHandler("Sign in to continue.", 401);
  return ownUser(updated);
}
