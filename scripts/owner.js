// 최고권한자 계정을 만들거나, 비밀번호를 잊었을 때 새로 정합니다.
// 사용법: node scripts/owner.js <아이디> <이름> <비밀번호가 적힌 파일>
const fs = require('fs');
const path = require('path');
const { db, ensureBucket } = require('../lib/db');
const { hashPassword } = require('../lib/password');
try { process.loadEnvFile(path.join(__dirname, '../.env')); } catch { /* 환경 변수를 직접 넣은 경우 */ }

async function main() {
  const [id, name, file] = process.argv.slice(2);
  if (!id || !name || !file) throw new Error('사용법: node scripts/owner.js <아이디> <이름> <비밀번호가 적힌 파일>');
  const login = id.trim().toLowerCase(), password = fs.readFileSync(file, 'utf8').trim();
  if (!/^[a-z0-9._-]{3,20}$/.test(login)) throw new Error('아이디는 영문 소문자, 숫자로 3~20자여야 합니다.');
  if (password.length < 8) throw new Error('비밀번호는 8자 이상이어야 합니다.');
  await ensureBucket();
  const secret = { password_hash: await hashPassword(password), must_change: false, attempts: 0 };
  const [found] = await db(`members?login_id=eq.${login}&select=id,role`);
  if (found && found.role !== 'owner') throw new Error('이미 다른 직원이 쓰는 아이디입니다.');
  if (found) {
    await db(`members?id=eq.${found.id}`, 'PATCH', secret);
    await db(`sessions?member_id=eq.${found.id}`, 'DELETE');
  } else await db('members', 'POST', { login_id: login, name: name.trim(), role: 'owner', ...secret });
  console.log(found ? '최고권한자 비밀번호를 새로 정했습니다.' : '최고권한자 계정을 만들었습니다.');
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
