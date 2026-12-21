import { createTransport, type Transporter } from 'nodemailer'
import { config } from '../config'
import { HttpError } from '../errors'

let transporter: Transporter | null = null

function smtpConfigured(): boolean {
  return Boolean(config.smtpHost && config.smtpUser && config.smtpPass)
}

function getTransporter(): Transporter {
  if (!transporter) {
    transporter = createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpPort === 465,
      auth: {
        user: config.smtpUser,
        pass: config.smtpPass,
      },
    })
  }
  return transporter
}

export async function sendVerificationCodeEmail(
  email: string,
  code: string,
): Promise<void> {
  if (!smtpConfigured()) {
    if (config.authDebugCode && config.nodeEnv !== 'production') {
      console.info(`[auth] 验证码 ${code} -> ${email}（本地调试模式）`)
      return
    }
    throw new HttpError(503, '邮件服务尚未配置，暂时无法发送验证码。')
  }

  await getTransporter().sendMail({
    from: config.smtpFrom,
    to: email,
    subject: '迹忆 · 登录验证码',
    text: `你的迹忆验证码是 ${code}，10 分钟内有效。\n\n如果这不是你本人操作，请忽略这封邮件。`,
    html: `
      <div style="font-family: Arial, 'Microsoft YaHei', sans-serif; color: #18323d; line-height: 1.7;">
        <h2 style="margin: 0 0 12px;">迹忆 · 旅行足迹墙</h2>
        <p>你的登录验证码是：</p>
        <p style="font-size: 30px; letter-spacing: 6px; font-weight: 700; color: #2f6bff;">${code}</p>
        <p>验证码 10 分钟内有效。如果不是你本人操作，请忽略这封邮件。</p>
      </div>
    `,
  })
}
