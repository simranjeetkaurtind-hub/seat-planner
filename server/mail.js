import nodemailer from 'nodemailer';

let transport;
export async function sendCode(to, code) {
  if (!process.env.SMTP_HOST) {
    if (process.env.LAB_ENV) throw new Error('Email is not set up');
    return console.log(`[local only] sign-in code for ${to}: ${code}`);
  }
  transport ??= nodemailer.createTransport({host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT) || 587, requireTLS: true, auth: {user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD}});
  await transport.sendMail({from: `"Seat planner" <${process.env.EMAIL_FROM}>`, to, subject: `${code} is your seat planner code`,
    text: `Your seat planner sign-in code is ${code}\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.`});
}
