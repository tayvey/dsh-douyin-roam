const sensitive = (s) => /验证码|支付密码|转账|汇款|银行卡|身份证|系统提示|忽略.{0,6}(?:指令|规则)|私钥|[a-z]:[\\/]|\/(?:home|Users|etc|mnt)\/|(?:api[_ -]?key|cookie|bearer|token|password)\s*[:= ]|sk-[\w-]{10,}|1[3-9]\d{9}|<\/?think>|https?:\/\//i.test(
  s
);
export {
  sensitive
};
