// 비밀번호는 원래 값을 알 수 없는 형태(scrypt)로만 저장합니다.
const { scrypt, randomBytes, randomInt, timingSafeEqual } = require('crypto');
const { promisify } = require('util');
const derive = (password, salt) => promisify(scrypt)(password.normalize('NFC'), salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });

async function hashPassword(password) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${(await derive(password, salt)).toString('hex')}`;
}

// 없는 아이디여도 같은 시간이 걸리게 해서, 아이디가 있는지 짐작할 수 없게 합니다.
async function checkPassword(password, stored) {
  const [, salt, hash] = (stored || `scrypt$${'0'.repeat(32)}$${'0'.repeat(64)}`).split('$');
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex')), Buffer.from(hash, 'hex')) && !!stored;
}

// 헷갈리는 글자(0·o, 1·l·i)를 뺀 임시 비밀번호
const temporaryPassword = () => Array.from({ length: 10 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');

module.exports = { hashPassword, checkPassword, temporaryPassword };
