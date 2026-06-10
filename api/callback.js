/**
 * 企微消息回调 — Vercel Serverless Function
 * 部署后 URL：https://你的项目.vercel.app/api/callback
 */

const crypto = require('crypto');

// ========== 配置区 ==========
const CONFIG = {
  TOKEN: 'aiBaoToken2026',
  ENCODING_AES_KEY: 'N345yAIkC4e1M7LCB8X4J64E6ZIaj9CnL6yCTwGrGx7',
  CORPID: 'wwc13575436ba0770d',
  AGENTID: '1000041',
};
// ============================

// 禁用 bodyParser，需要原始 XML 正文
export const config = { api: { bodyParser: false } };

// ---------- 工具函数 ----------

function decryptAES(encryptedMsg) {
  const key = Buffer.from(CONFIG.ENCODING_AES_KEY + '=', 'base64');
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, key.slice(0, 16));
  decipher.setAutoPadding(false);
  let decrypted = decipher.update(encryptedMsg, 'base64', 'utf8');
  decrypted += decipher.final('utf8');
  const content = decrypted.slice(16);
  const msgLen = content.slice(0, 4).readUInt32BE(0);
  return content.slice(4, 4 + msgLen);
}

function encryptAES(msg) {
  const key = Buffer.from(CONFIG.ENCODING_AES_KEY + '=', 'base64');
  const random = crypto.randomBytes(16);
  const msgBuf = Buffer.from(msg, 'utf8');
  const corpIdBuf = Buffer.from(CONFIG.CORPID, 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(msgBuf.length, 0);
  const content = Buffer.concat([random, lenBuf, msgBuf, corpIdBuf]);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, key.slice(0, 16));
  cipher.setAutoPadding(true);
  let encrypted = cipher.update(content);
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  return encrypted.toString('base64');
}

function sha1(...parts) {
  return crypto.createHash('sha1').update(parts.join('')).digest('hex');
}

function buildReply(replyMsg) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = crypto.randomBytes(8).toString('hex');
  const encrypt = encryptAES(replyMsg);
  const msgSignature = sha1(CONFIG.TOKEN, timestamp, nonce, encrypt);
  return `<xml><Encrypt><![CDATA[${encrypt}]]></Encrypt><MsgSignature><![CDATA[${msgSignature}]]></MsgSignature><TimeStamp>${timestamp}</TimeStamp><Nonce><![CDATA[${nonce}]]></Nonce></xml>`;
}

function parseXML(xml) {
  const get = (tag) => {
    const m = xml.match(new RegExp(`<${tag}>.*?<!\\[CDATA\\[(.*?)\\]\\]><\\/${tag}>`));
    return m ? m[1] : '';
  };
  return { ToUserName: get('ToUserName'), FromUserName: get('FromUserName'), MsgType: get('MsgType'), Content: get('Content') };
}

function buildTextReply(fromUser, toUser, content) {
  return `<xml><ToUserName><![CDATA[${toUser}]]></ToUserName><FromUserName><![CDATA[${fromUser}]]></FromUserName><CreateTime>${Math.floor(Date.now() / 1000)}</CreateTime><MsgType><![CDATA[text]]></MsgType><Content><![CDATA[${content}]]></Content></xml>`;
}

// ---------- 主入口 ----------

export default async function handler(req, res) {
  // GET：URL 验证
  if (req.method === 'GET') {
    const { msg_signature, timestamp, nonce, echostr } = req.query;
    const sign = sha1(CONFIG.TOKEN, timestamp, nonce, echostr);
    if (sign !== msg_signature) {
      return res.status(403).send('signature failed');
    }
    const msg = decryptAES(echostr);
    return res.status(200).send(msg);
  }

  // POST：接收消息
  if (req.method === 'POST') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('utf8');

    const incoming = parseXML(body);
    const userMsg = incoming.Content || '';
    const fromUser = incoming.ToUserName;
    const toUser = incoming.FromUserName;

    console.log('收到消息:', { user: toUser, msg: userMsg });

    // ========== 客服逻辑 ==========
    let replyText = '感谢您的留言，我们已收到，会尽快回复您！';

    if (/你好|hello|hi/i.test(userMsg)) {
      replyText = '您好！我是 AI宝，有什么可以帮您的吗？😊';
    } else if (/价格|费用|多少钱/.test(userMsg)) {
      replyText = '您可以先告诉我您的需求，我会为您推荐最合适的方案！';
    } else if (/人工/.test(userMsg)) {
      replyText = '正在为您转接人工客服，请稍候……';
    }
    // =============================

    const replyXml = buildTextReply(fromUser, toUser, replyText);
    const output = buildReply(replyXml);

    res.setHeader('Content-Type', 'application/xml');
    return res.status(200).send(output);
  }

  return res.status(405).send('Method Not Allowed');
}
