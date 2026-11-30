
require("dotenv").config();

const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function resetPassword() {
  try {
    const email = process.env.TARGET_EMAIL;
    const newPassword = process.env.NEW_PASSWORD;

    if (!email || !newPassword || newPassword.length < 8) {
      throw new Error("Email or password is invalid.");
    }

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new Error("User not found.");
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);

    await prisma.user.update({
      where: { email },
      data: { passwordHash },
    });

    console.log("Password reset successfully!");
    console.log("Account:", user.email);
    console.log("Role:", user.role);

  } catch (error) {
    console.error("Error:", error.message);
  } finally {
    await prisma.$disconnect();
  }
}

resetPassword();


// $env:TARGET_EMAIL = Read-Host "Enter registered email"
// $secure = Read-Host "Enter new password" -AsSecureString
// $env:NEW_PASSWORD = [System.Net.NetworkCredential]::new("", $secure).Password
// node reset-password.js
// Remove-Item Env:TARGET_EMAIL
// Remove-Item Env:NEW_PASSWORD