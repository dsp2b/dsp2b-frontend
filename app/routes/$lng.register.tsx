import { useParams } from "react-router";
import { Button, Card, Form, Input, Typography, message } from "antd";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

export default function Register() {
  const { lng } = useParams();
  const [getVcodeTimer, setGetVcodeTimer] = useState(0);
  const [sendingCode, setSendingCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [email, setEmail] = useState("");
  const { t } = useTranslation();

  const countingDown = getVcodeTimer > 0;
  useEffect(() => {
    if (!countingDown) return;
    const timer = setInterval(() => {
      setGetVcodeTimer((v) => (v <= 1 ? 0 : v - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [countingDown]);

  async function handleSendCode() {
    if (!email) {
      message.error({ content: t("require_email"), duration: 3 });
      return;
    }
    setSendingCode(true);
    try {
      const resp = await fetch("/web-api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sendCode",
          purpose: "register",
          email,
          lng,
        }),
      });
      const data = await resp.json();
      if (data.code) {
        message.error({ content: data.msg, duration: 3 });
      } else {
        setGetVcodeTimer(data.data?.retryAfter ?? 60);
      }
    } finally {
      setSendingCode(false);
    }
  }

  async function handleRegister(values: {
    username: string;
    email: string;
    email_vcode: string;
    password: string;
    password2: string;
  }) {
    if (values.password !== values.password2) {
      message.error({ content: t("repassword"), duration: 3 });
      return;
    }
    setSubmitting(true);
    try {
      const resp = await fetch("/web-api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register",
          email: values.email,
          code: values.email_vcode,
          username: values.username,
          password: values.password,
          lng,
        }),
      });
      const data = await resp.json();
      if (data.code) {
        message.error({ content: data.msg, duration: 3 });
      } else {
        message.success({
          content: t("register_success"),
          duration: 3,
          onClose() {
            window.location.href = "/";
          },
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col items-center w-full gap-2">
      <div>
        <Typography.Title level={3} className="!m-0">
          {t("dsp2b_title")}
        </Typography.Title>
        <Typography.Text>{t("dsp2b_subtitle")}</Typography.Text>
      </div>
      <Card
        style={{
          maxWidth: "400px",
          width: "100%",
        }}
      >
        <Typography.Title level={3} className="block text-center">
          {t("register")}
        </Typography.Title>
        <Form
          layout="vertical"
          initialValues={{ remember: true }}
          onFinish={(values) => {
            void handleRegister(values);
            return false;
          }}
        >
          <Form.Item
            name="username"
            label={t("username")}
            rules={[{ required: true }, { type: "string", min: 2, max: 20 }]}
          >
            <Input name="username" />
          </Form.Item>
          <Form.Item
            name="email"
            label={t("email")}
            rules={[{ required: true }, { type: "email" }]}
          >
            <Input value={email} onChange={(v) => setEmail(v.target.value)} />
          </Form.Item>
          <Form.Item
            name="email_vcode"
            label={t("email_vcode")}
            rules={[{ required: true }, { type: "string", len: 6 }]}
          >
            <div className="flex flex-row gap-2">
              <Input />
              <Button
                type="primary"
                disabled={getVcodeTimer > 0}
                loading={sendingCode}
                onClick={() => void handleSendCode()}
              >
                {getVcodeTimer > 0 ? `请等待${getVcodeTimer}秒` : "获取验证码"}
              </Button>
            </div>
          </Form.Item>
          <Form.Item
            name="password"
            label={t("password")}
            rules={[{ required: true }, { type: "string", min: 8, max: 64 }]}
          >
            <Input.Password name="password" required />
          </Form.Item>
          <Form.Item
            name="password2"
            label={t("repassword")}
            rules={[{ required: true }, { type: "string", min: 8, max: 64 }]}
          >
            <Input.Password name="password2" required />
          </Form.Item>
          <Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              loading={submitting}
              className="w-full"
            >
              {t("register")}
            </Button>
            <Button type="link" href="./login" className="float-right">
              {t("have_account_go_login")}
            </Button>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
}
