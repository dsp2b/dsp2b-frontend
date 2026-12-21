import bcrypt from "bcrypt";
import nodemailer from "nodemailer";
import i18next from "~/i18next.server";
import { isStrongPassword } from "~/utils/account-input";
import type { VerifyCodePurpose } from "~/utils/verify-code";

export interface UserAuth {
  id: string;
  username: string;
  avatar: string;
}

export interface UserInfo {
  id: string;
  username: string;
  avatar: string;
}

export class UserSvc {
  static hashPassword(password: string) {
    return bcrypt.hashSync(password, 10);
  }

  static isStrongPassword(password: string) {
    return isStrongPassword(password);
  }

  static async sendAuthVerifyEmail(options: {
    lng: string;
    to: string;
    purpose: VerifyCodePurpose;
    code: string;
    username?: string;
  }) {
    const transporter = nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: 465,
      secure: true,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
    });

    const t = await i18next.getFixedT(options.lng, "mail");
    const isReset = options.purpose === "reset";
    const subject = isReset ? t("reset_subject") : t("register_subject");
    const text = isReset
      ? t("reset_body", {
          code: options.code,
          username: options.username ?? "",
        })
      : t("register_body", {
          code: options.code,
        });

    await transporter.sendMail({
      from: '"DSP2B" <' + process.env.EMAIL_USER + ">",
      to: options.to,
      subject,
      text,
    });
  }
}
