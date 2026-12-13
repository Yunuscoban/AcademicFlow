const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const testDatabase = 'academicflow_auth_test';
const testOrigin = 'http://127.0.0.1:3000';
const randomSecret = () => randomBytes(32).toString('hex');

function runComposeTest() {
  const root = resolve(__dirname, '../..');
  const project = `academicflow-auth-check-${randomBytes(8).toString('hex')}`;
  const env = {
    ...process.env,
    COMPOSE_DISABLE_ENV_FILE: '1',
    APP_PORT: '0',
    APP_ORIGINS: testOrigin,
    LOCAL_HTTP: 'true',
    DB_NAME: testDatabase,
    DB_USER: 'academicflow_test_user',
    DB_PASSWORD: randomSecret(),
    DB_ROOT_PASSWORD: randomSecret(),
    JWT_SECRET: randomSecret(),
  };

  function compose(args, input) {
    const result = spawnSync('docker', ['compose', '-f', 'compose.yaml', '-p', project, ...args], {
      cwd: root,
      env,
      stdio: [input ? 'pipe' : 'ignore', 'inherit', 'inherit'],
      input,
    });
    return result.status === 0;
  }

  try {
    if (!compose(['up', '-d', '--wait', '--wait-timeout', '180', 'db'])) {
      throw new Error('Isolated MySQL test database failed to start.');
    }

    const projectTests = readFileSync(resolve(__dirname, 'projects.mysql.cjs'));
    if (!compose([
      'run', '--rm', '--build', '--no-deps', '-T', '-e', 'NODE_ENV=test',
      'app', 'node', '-', 'migration-cycle',
    ], projectTests)) {
      throw new Error('MySQL project model or migration test failed.');
    }

    if (!compose(['up', '-d', '--wait', '--wait-timeout', '180', 'app'])) {
      throw new Error('Isolated Compose project failed to start.');
    }

    if (!compose(['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-', 'verify-upgrade'], projectTests)) {
      throw new Error('MySQL project migration upgrade test failed.');
    }

    const verified = compose([
      'exec', '-T', '-e', 'NODE_ENV=test', '-e', 'ACADEMICFLOW_SMOKE_INSIDE=1', 'app', 'node',
    ], readFileSync(__filename));

    if (!verified) throw new Error('MySQL authentication smoke test failed.');
    if (!compose(['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-'],
      readFileSync(resolve(__dirname, 'project-api.mysql.cjs')))) {
      throw new Error('MySQL project HTTP API tests failed.');
    }
    if (!compose(['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-'],
      readFileSync(resolve(__dirname, 'meetings.mysql.cjs')))) {
      throw new Error('MySQL meeting model or workflow tests failed.');
    }
    if (!compose(['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-'],
      readFileSync(resolve(__dirname, 'meeting-api.mysql.cjs')))) {
      throw new Error('MySQL meeting HTTP API tests failed.');
    }
    if (!compose(['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-'],
      readFileSync(resolve(__dirname, 'feedback.mysql.cjs')))) {
      throw new Error('MySQL feedback model or workflow tests failed.');
    }
    if (!compose(['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-'],
      readFileSync(resolve(__dirname, 'feedback-api.mysql.cjs')))) {
      throw new Error('MySQL feedback HTTP API tests failed.');
    }
    if (!compose(['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-'],
      readFileSync(resolve(__dirname, 'dashboard.mysql.cjs')))) {
      throw new Error('MySQL dashboard HTTP API tests failed.');
    }
    if (!compose(['exec', '-T', '-e', 'NODE_ENV=test', 'app', 'node', '-'],
      readFileSync(resolve(__dirname, 'notifications.mysql.cjs')))) {
      throw new Error('MySQL notification HTTP API tests failed.');
    }
  } finally {
    // Only the randomly named project and its own test volume are targeted.
    if (!compose(['down', '--volumes'])) {
      console.error(`Isolated Compose cleanup failed for ${project}.`);
      process.exitCode = 1;
    }
  }
}

async function provisionAdvisor(email, password) {
  await new Promise((resolve, reject) => {
    const child = spawn('script', ['-q', '-e', '-E', 'never', '-c',
      'node src/scripts/create-advisor.js', '/dev/null']);
    const prompts = [
      ['Ad soyad: ', 'Örnek Danışman'],
      ['E-posta: ', email],
      ['Parola: ', password],
    ];
    let step = 0;
    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Advisor operator prompt timed out.'));
    }, 12000);

    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk;
      if (step < prompts.length && output.includes(prompts[step][0])) {
        child.stdin.write(`${prompts[step][1]}\n`);
        step += 1;
      }
    });
    child.stderr.resume();
    child.stdin.on('error', reject);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && step === prompts.length && output.includes('Danışman hesabı oluşturuldu.')
        && !output.includes(password)) {
        resolve();
      } else {
        reject(new Error('Interactive advisor creation or password masking failed.'));
      }
    });
  });
}

async function verifyMySqlAuth() {
  assert(process.env.NODE_ENV === 'test' && process.env.DB_NAME === testDatabase,
    'Authentication smoke test requires the dedicated test environment and schema.');
  const bcrypt = require('bcrypt');
  const { createDatabase } = require('./src/config/database');
  const { defineUser } = require('./src/models/user');
  const database = createDatabase();

  function api(method, path, { body, cookie, origin = testOrigin } = {}) {
    const headers = { Origin: origin };
    if (body) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    return fetch(`${testOrigin}/api/${path}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000),
    });
  }

  try {
    assert.equal((await api('GET', 'health')).status, 200);
    assert.equal((await api('GET', 'auth/me')).status, 401);

    const student = {
      fullName: 'Örnek Öğrenci', email: 'student@example.test', password: randomSecret(),
    };
    for (const newline of ['\r', '\n']) {
      const invalid = await api('POST', 'auth/register', { body: { ...student, password: student.password + newline } });
      assert.equal(invalid.status, 400);
      assert.equal((await invalid.json()).error.code, 'VALIDATION_ERROR');
    }

    const registrations = await Promise.all([
      api('POST', 'auth/register', { body: student }),
      api('POST', 'auth/register', { body: { ...student, email: ' STUDENT@EXAMPLE.TEST ' } }),
    ]);
    assert.deepEqual(registrations.map((response) => response.status).sort(), [201, 409]);
    const publicRegistration = await registrations.find((response) => response.status === 201).json();
    assert.equal(publicRegistration.data.role, 'student');
    assert(!Object.hasOwn(publicRegistration.data, 'passwordHash'));

    const User = defineUser(database);
    const stored = await User.scope('withPassword').findOne({ where: { email: student.email } });
    assert(stored && bcrypt.getRounds(stored.passwordHash) === 12);
    assert(await bcrypt.compare(student.password, stored.passwordHash));
    assert.equal(await User.count({ where: { email: student.email } }), 1);
    console.log('Real MySQL: student registration, concurrent duplicate protection and bcrypt verified.');

    const advisor = { email: 'advisor@example.test', password: randomSecret() };
    await provisionAdvisor(advisor.email, advisor.password);
    for (const [account, role] of [[student, 'student'], [advisor, 'advisor']]) {
      const { email, password } = account;
      const login = await api('POST', 'auth/login', { body: { email, password } });
      assert.equal(login.status, 200);
      const cookie = login.headers.getSetCookie()[0];
      assert(Boolean(cookie?.includes('HttpOnly') && cookie.includes('SameSite=Lax')));
      const current = await api('GET', 'auth/me', { cookie: cookie.split(';')[0] });
      assert.equal(current.status, 200);
      const identity = (await current.json()).data;
      assert.equal(identity.role, role);
      assert(!Object.hasOwn(identity, 'passwordHash'));
      assert.equal((await api('POST', 'auth/logout', { origin: 'http://outside.test' })).status, 403);
      const logout = await api('POST', 'auth/logout', { cookie: cookie.split(';')[0] });
      assert.equal(logout.status, 204);
      assert(Boolean(logout.headers.getSetCookie()[0]?.startsWith('academicflow_session=;')));
    }
    console.log('Real Compose API: interactive advisor creation with masked input, both roles, session and logout verified.');
  } finally {
    await database.close();
  }
}

if (process.env.ACADEMICFLOW_SMOKE_INSIDE === '1' && !process.argv[1]) {
  verifyMySqlAuth().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
} else {
  try {
    runComposeTest();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
