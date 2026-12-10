export function sendRecoveryNotification(mailer, { email, resetUrl }) {
  return mailer.send({
    to: email,
    subject: "Reset your StarkBid password",
    text: `Open this link to reset your StarkBid password:\n\n${resetUrl}\n\nIf you did not request a reset, you can ignore this message.`,
  });
}
