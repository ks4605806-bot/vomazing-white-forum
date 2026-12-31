const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');

const app = express();
const db = new Database(process.env.DB_FILE || 'forum.sqlite');
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 username TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'user',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS categories (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 icon TEXT NOT NULL DEFAULT '💬'
);
CREATE TABLE IF NOT EXISTS topics (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 category_id INTEGER NOT NULL REFERENCES categories(id),
 user_id INTEGER NOT NULL REFERENCES users(id),
 title TEXT NOT NULL,
 body TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS replies (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 topic_id INTEGER NOT NULL REFERENCES topics(id),
 user_id INTEGER NOT NULL REFERENCES users(id),
 body TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

const count = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
if (!count) {
  const add = db.prepare('INSERT INTO categories(name, description, icon) VALUES(?,?,?)');
  add.run('Новости проекта', 'Обновления, важные события и объявления VOMAZING WHITE.', '📢');
  add.run('Общий форум', 'Общение участников сообщества.', '💬');
  add.run('Государственные организации', 'Правительство, полиция и другие структуры.', '🏛️');
  add.run('Жалобы и обращения', 'Обращения к администрации форума.', '🛡️');
}

app.use(helmet({ contentSecurityPolicy: false }));
app.set('trust proxy', 1);
app.use(express.urlencoded({ extended: false, limit: '30kb' }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'change-this-secret-before-public-deployment',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1000 * 60 * 60 * 24 * 7 }
}));
app.use(express.static(path.join(__dirname, 'public')));

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const user = req => req.session.user || null;
const isAdmin = req => user(req) && ['owner','admin','moderator'].includes(user(req).role);
const isOwner = req => user(req)?.role === 'owner';
db.prepare("UPDATE users SET role='owner' WHERE username=?")
  .run('Matthew Dixon');
const page = (req, title, content) => {
 const u = user(req);
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — VOMAZING WHITE</title><link rel="stylesheet" href="/style.css"></head><body>
 <header class="top"><a class="brand" href="/">♛ VOMAZING <b>WHITE</b></a><nav><a href="/">Главная</a><a href="/category/1">Форум</a>${isAdmin(req)?'<a href="/admin">Управление</a>':''}</nav><div class="account">${u?`<span>${esc(u.username)} · ${esc(u.role)}</span><form method="post" action="/logout"><button class="ghost">Выйти</button></form>`:`<a class="ghost" href="/login">Войти</a><a class="btn small" href="/register">Регистрация</a>`}</div></header>
 <main>${content}</main><footer>VOMAZING WHITE · Играй. Общайся. Развивайся.</footer></body></html>`;
};
const requireLogin = (req,res,next) => user(req) ? next() : res.redirect('/login');
const requireAdmin = (req,res,next) => isAdmin(req) ? next() : res.status(403).send(page(req,'Нет доступа','<section class="panel"><h1>Нет доступа</h1><p>Этот раздел доступен только команде форума.</p><a href="/">На главную</a></section>'));
app.get('/profile/:id',(req,res)=>{
  const p = db.prepare(
    'SELECT id, username, role, created_at FROM users WHERE id=?'
  ).get(Number(req.params.id));

  if (!p) return res.status(404).send(page(req,'Профиль','Пользователь не найден'));

  const topics = db.prepare(
    'SELECT id,title,created_at FROM topics WHERE user_id=? ORDER BY id DESC LIMIT 10'
  ).all(p.id);

  res.send(page(req,'Профиль',`
    <section class="panel narrow">
      <h1>${esc(p.username)}</h1>
      <p class="role">${esc(p.role)}</p>
      <p class="muted">Дата регистрации: ${esc(p.created_at)}</p>
      <h2>Последние темы</h2>
      ${topics.map(t=>`<p><a href="/topic/${t.id}">${esc(t.title)}</a></p>`).join('') || '<p>Пока нет тем.</p>'}
    </section>
  `));
});
app.get('/', (req,res) => {
 const cats = db.prepare(`SELECT c.*, COUNT(t.id) topics FROM categories c LEFT JOIN topics t ON t.category_id=c.id GROUP BY c.id ORDER BY c.id`).all();
 const recent = db.prepare(`SELECT t.*,u.username,c.name category FROM topics t JOIN users u ON u.id=t.user_id JOIN categories c ON c.id=t.category_id ORDER BY t.id DESC LIMIT 6`).all();
 res.send(page(req,'Главная',`<section class="hero"><div class="eyebrow">СООБЩЕСТВО ВОМАЗИНГ RP</div><h1>VOMAZING <em>WHITE</em></h1><p>Твоя площадка для общения, новостей и игровых проектов.</p><div class="actions"><a class="btn" href="#sections">Перейти на форум</a>${user(req)?'':'<a class="btn outline" href="/register">Создать аккаунт</a>'}</div></section>
 <div class="columns"><section id="sections"><h2>Разделы форума</h2>${cats.map(c=>`<a class="category" href="/category/${c.id}"><span class="caticon">${esc(c.icon)}</span><div class="cattext"><b>${esc(c.name)}</b><small>${esc(c.description)}</small></div><span class="muted">${c.topics} тем</span><span class="arrow">›</span></a>`).join('')}</section>
 <aside><div class="panel"><h3>Сообщество</h3><div class="stat"><strong>${db.prepare('SELECT COUNT(*) n FROM users').get().n}</strong><small>Пользователей</small></div><div class="stat"><strong>${db.prepare('SELECT COUNT(*) n FROM topics').get().n}</strong><small>Тем на форуме</small></div></div><div class="panel"><h3>Последние темы</h3>${recent.map(t=>`<a class="recent" href="/topic/${t.id}"><b>${esc(t.title)}</b><small>${esc(t.category)} · ${esc(t.username)}</small></a>`).join('') || '<p class="muted">Пока нет публикаций.</p>'}</div></aside></div>`));
});

app.get('/register',(req,res)=>{
 const first = db.prepare('SELECT COUNT(*) n FROM users').get().n === 0;
 res.send(page(req,'Создать аккаунт',`<section class="panel narrow"><h1>${first?'Создать аккаунт владельца':'Регистрация на форуме'}</h1><p class="muted">${first?'Первый зарегистрированный пользователь получит права владельца форума.':'Создайте аккаунт участника сообщества VOMAZING WHITE.'}</p><form method="post" action="/register" class="stack"><label>Никнейм<input name="username" required minlength="3" maxlength="24" ${first?'value="Matthew Dixon"':''}></label><label>Пароль<input name="password" type="password" required minlength="10" autocomplete="new-password"></label><button class="btn">${first?'Создать аккаунт владельца':'Зарегистрироваться'}</button></form></section>`));
});
app.post('/register',(req,res)=>{
 const username=String(req.body.username||'').trim(), password=String(req.body.password||'');
 if(username.length<3||username.length>24||password.length<10) return res.status(400).send('Проверьте никнейм и пароль (не менее 10 символов).');
 const hash=bcrypt.hashSync(password,12);
 try {
   const info = db.transaction(() => {
     const first = db.prepare('SELECT COUNT(*) n FROM users').get().n === 0;
     return db.prepare('INSERT INTO users(username,password_hash,role) VALUES(?,?,?)').run(username,hash,first?'owner':'user');
   })();
   const role = db.prepare('SELECT role FROM users WHERE id=?').get(Number(info.lastInsertRowid)).role;
   req.session.user={id:Number(info.lastInsertRowid),username,role};
   res.redirect(role==='owner'?'/admin':'/');
 } catch(e) { res.status(409).send('Такой никнейм уже занят. <a href="/register">Вернуться</a>'); }
});
app.get('/login',(req,res)=>res.send(page(req,'Вход','<section class="panel narrow"><h1>Вход на форум</h1><form method="post" action="/login" class="stack"><label>Никнейм<input name="username" required></label><label>Пароль<input name="password" type="password" required></label><button class="btn">Войти</button></form></section>')));
app.post('/login',(req,res)=>{
 const u=db.prepare('SELECT * FROM users WHERE username=?').get(String(req.body.username||'').trim());
 if(!u||!bcrypt.compareSync(String(req.body.password||''),u.password_hash)) return res.status(401).send(page(req,'Ошибка входа','<section class="panel narrow"><h1>Неверный логин или пароль</h1><a href="/login">Попробовать снова</a></section>'));
 req.session.user={id:u.id,username:u.username,role:u.role};res.redirect('/');
});
app.post('/logout',(req,res)=>req.session.destroy(()=>res.redirect('/')));

app.get('/category/:id',(req,res)=>{
 const c=db.prepare('SELECT * FROM categories WHERE id=?').get(Number(req.params.id));
 if(!c) return res.status(404).send(page(req,'Не найдено','<h1>Раздел не найден</h1>'));
 const topics=db.prepare(`SELECT t.*,u.username,(SELECT COUNT(*) FROM replies r WHERE r.topic_id=t.id) replies FROM topics t JOIN users u ON u.id=t.user_id WHERE category_id=? ORDER BY t.id DESC`).all(c.id);
 res.send(page(req,c.name,`<div class="crumb"><a href="/">Главная</a> / ${esc(c.name)}</div><section class="panel"><div class="heading"><div><h1>${esc(c.icon)} ${esc(c.name)}</h1><p class="muted">${esc(c.description)}</p></div>${user(req)?`<a class="btn" href="/new-topic/${c.id}">＋ Новая тема</a>`:''}</div>${topics.map(t=>`<a class="topicrow" href="/topic/${t.id}"><div><b>${esc(t.title)}</b><small>Автор: ${esc(t.username)} · ${esc(t.created_at)}</small></div><span class="muted">${t.replies} ответов</span></a>`).join('')||'<p class="muted">В этом разделе пока нет тем.</p>'}</section>`));
});
app.get('/new-topic/:id',requireLogin,(req,res)=>{
 const c=db.prepare('SELECT * FROM categories WHERE id=?').get(Number(req.params.id)); if(!c)return res.redirect('/');
 res.send(page(req,'Новая тема',`<section class="panel narrow"><h1>Новая тема · ${esc(c.name)}</h1><form method="post" action="/new-topic/${c.id}" class="stack"><label>Заголовок<input name="title" maxlength="100" required></label><label>Сообщение<textarea name="body" rows="8" maxlength="10000" required></textarea></label><button class="btn">Опубликовать</button></form></section>`));
});
app.post('/new-topic/:id',requireLogin,(req,res)=>{
 const c=db.prepare('SELECT id FROM categories WHERE id=?').get(Number(req.params.id)); if(!c)return res.redirect('/');
 const title=String(req.body.title||'').trim(),body=String(req.body.body||'').trim(); if(!title||!body)return res.status(400).send('Заполните все поля.');
 const x=db.prepare('INSERT INTO topics(category_id,user_id,title,body) VALUES(?,?,?,?)').run(c.id,user(req).id,title,body);res.redirect('/topic/'+x.lastInsertRowid);
});
app.get('/topic/:id',(req,res)=>{
 const t=db.prepare(`SELECT t.*,u.username,c.name category FROM topics t JOIN users u ON u.id=t.user_id JOIN categories c ON c.id=t.category_id WHERE t.id=?`).get(Number(req.params.id));
 if(!t)return res.status(404).send(page(req,'Не найдено','<h1>Тема не найдена</h1>'));
 const replies=db.prepare(`SELECT r.*,u.username,u.role FROM replies r JOIN users u ON u.id=r.user_id WHERE topic_id=? ORDER BY r.id`).all(t.id);
 res.send(page(req,t.title,`<div class="crumb"><a href="/">Главная</a> / <a href="/category/${t.category_id}">${esc(t.category)}</a></div><article class="panel"><h1>${esc(t.title)}</h1><div class="muted">Автор: ${esc(t.username)} · ${esc(t.created_at)}</div><div class="postbody">${esc(t.body).replace(/\n/g,'<br>')}</div></article><h2>Ответы (${replies.length})</h2>${replies.map(r=>`<article class="panel reply"><b>${esc(r.username)}</b> <span class="role">${esc(r.role)}</span><div class="postbody">${esc(r.body).replace(/\n/g,'<br>')}</div></article>`).join('')}${user(req)?`<section class="panel"><h3>Ответить</h3><form method="post" action="/topic/${t.id}/reply" class="stack"><textarea name="body" rows="4" maxlength="5000" required placeholder="Ваш ответ..."></textarea><button class="btn">Отправить ответ</button></form></section>`:'<p><a href="/login">Войдите</a>, чтобы ответить.</p>'}`));
});
app.post('/topic/:id/reply',requireLogin,(req,res)=>{
 const t=db.prepare('SELECT id FROM topics WHERE id=?').get(Number(req.params.id)); if(!t)return res.redirect('/');
 const body=String(req.body.body||'').trim(); if(!body)return res.redirect('/topic/'+t.id);
 db.prepare('INSERT INTO replies(topic_id,user_id,body) VALUES(?,?,?)').run(t.id,user(req).id,body);res.redirect('/topic/'+t.id);
});

app.get('/admin',requireAdmin,(req,res)=>{
 const cats=db.prepare('SELECT * FROM categories ORDER BY id').all();
 const users=db.prepare('SELECT id,username,role,created_at FROM users ORDER BY id').all();
 res.send(page(req,'Управление форумом',`<section class="panel"><h1>Панель управления</h1><p class="muted">Добро пожаловать, ${esc(user(req).username)}. Уровень доступа: ${esc(user(req).role)}.</p><h2>Разделы</h2>${cats.map(c=>`<div class="adminrow"><b>${esc(c.icon)} ${esc(c.name)}</b>${isOwner(req)?`<form method="post" action="/admin/category/${c.id}/delete" onsubmit="return confirm('Удалить раздел и его темы?')"><button class="danger">Удалить</button></form>`:''}</div>`).join('')}${isOwner(req)?`<h2>Добавить раздел</h2><form method="post" action="/admin/category" class="stack"><label>Название<input name="name" required maxlength="60"></label><label>Описание<input name="description" maxlength="160"></label><label>Иконка<input name="icon" value="💬" maxlength="8"></label><button class="btn">Добавить раздел</button></form>`:''}</section><section class="panel"><h2>Пользователи</h2>${users.map(x=>`<div class="adminrow"><b>${esc(x.username)}</b><span class="role">${esc(x.role)}</span>${isOwner(req)&&x.role!=='owner'?`<form method="post" action="/admin/user/${x.id}/role"><select name="role"><option value="user">Пользователь</option><option value="moderator">Модератор</option><option value="admin">Администратор</option></select><button class="btn small">Сохранить</button></form>`:''}</div>`).join('')}</section>`));
});
app.post('/admin/category',requireAdmin,(req,res)=>{
 if(!isOwner(req))return res.sendStatus(403);
 const name=String(req.body.name||'').trim();if(name)db.prepare('INSERT INTO categories(name,description,icon) VALUES(?,?,?)').run(name,String(req.body.description||''),String(req.body.icon||'💬'));res.redirect('/admin');
});
app.post('/admin/category/:id/delete',requireAdmin,(req,res)=>{
 if(!isOwner(req))return res.sendStatus(403);
 const id=Number(req.params.id);db.prepare('DELETE FROM replies WHERE topic_id IN (SELECT id FROM topics WHERE category_id=?)').run(id);db.prepare('DELETE FROM topics WHERE category_id=?').run(id);db.prepare('DELETE FROM categories WHERE id=?').run(id);res.redirect('/admin');
});
app.post('/admin/user/:id/role',requireAdmin,(req,res)=>{
 if(!isOwner(req))return res.sendStatus(403);
 const role=['user','moderator','admin'].includes(req.body.role)?req.body.role:'user';
 db.prepare("UPDATE users SET role=? WHERE id=? AND role!='owner'").run(role,Number(req.params.id));res.redirect('/admin');
});

const port=process.env.PORT||3000;
app.listen(port,()=>console.log(`VOMAZING WHITE forum listening on ${port}`));
