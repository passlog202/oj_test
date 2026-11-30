function credentialsSetup(role) {
  return [
    `const userAccount = pm.environment.get("account${role}");`,
    `const userPassword = pm.environment.get("password${role}");`,
    'const validAccount = typeof userAccount === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{2,63}$/.test(userAccount);',
    'const validPassword = typeof userPassword === "string" && [...userPassword].length >= 8',
    '  && require("buffer").Buffer.byteLength(userPassword, "utf8") <= 72 && !userPassword.includes(String.fromCharCode(0));',
    'if (!validAccount || !validPassword) {',
    `  console.log("BLOCKED", "账号 ${role} 的环境变量缺失或格式不符合接口约束");`,
    '  pm.execution.skipRequest();',
    '  return;',
    '}',
    // Postman expands variable markers in raw bodies even after a prerequest script updates them.
    String.raw`const raw = JSON.stringify({ userAccount, userPassword }).replaceAll("{{", "\\u007b\\u007b");`,
    'pm.request.body.update({ mode: "raw", raw });',
  ]
}

module.exports = { credentialsSetup }
