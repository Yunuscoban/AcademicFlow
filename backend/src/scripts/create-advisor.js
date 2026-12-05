const { stdin, stdout } = require('node:process');
const { createInterface } = require('node:readline/promises');
const { Writable } = require('node:stream');
const { createDatabase } = require('../config/database');
const { HttpError } = require('../errors/http-error');
const { defineUser } = require('../models/user');
const { createAuthService } = require('../services/auth.service');
const { readRegistration } = require('../validation/auth.validation');

async function readAccount() {
  const abort = new AbortController();
  let hideInput = false;
  const output = new Writable({
    write(chunk, encoding, callback) {
      if (hideInput) callback();
      else stdout.write(chunk, encoding, callback);
    },
  });
  const terminal = createInterface({ input: stdin, output, terminal: true, historySize: 0 });
  terminal.on('SIGINT', () => abort.abort());
  terminal.on('close', () => abort.abort());

  try {
    const options = { signal: abort.signal };
    const fullName = await terminal.question('Ad soyad: ', options);
    const email = await terminal.question('E-posta: ', options);
    hideInput = true;
    stdout.write('Parola: ');
    const password = await terminal.question('', options);
    stdout.write('\n');
    return readRegistration({ fullName, email, password });
  } finally {
    terminal.close();
  }
}

async function main() {
  if (!stdin.isTTY || !stdout.isTTY || process.argv.length !== 2) {
    throw new HttpError(400, 'TTY_REQUIRED', 'Komutu etkileşimli terminalde, argümansız çalıştırın.');
  }

  const account = await readAccount();
  const database = createDatabase();
  try {
    await createAuthService(defineUser(database)).createAdvisor(account);
    console.info('Danışman hesabı oluşturuldu.');
  } finally {
    await database.close();
  }
}

main().catch((error) => {
  console.error(error instanceof HttpError ? error.message : 'Danışman hesabı oluşturulamadı.');
  process.exitCode = 1;
});
