"""Optional: create a teacher demo account securely, credentials only in environment.

DEMO_EMAIL=demo@domain.tld DEMO_PASSWORD='unique-long-password' DEMO_NAME='Демо' python -m scripts.create_test_user
Run in the SAME env/volume as your deployed application, e.g. inside its container.
"""
import os
from contextlib import closing
from server.app import connect, initialize_db, PASSWORD_HASHER


def main():
    email = os.environ.get('DEMO_EMAIL', '').strip().lower()
    password = os.environ.get('DEMO_PASSWORD', '')
    name = os.environ.get('DEMO_NAME', 'Демонстрация')
    if not email or '@' not in email or len(password) < 10 or len(name) < 2:
        raise SystemExit('Set DEMO_EMAIL, DEMO_PASSWORD (min 10 chars) and DEMO_NAME in the environment.')
    initialize_db()
    with closing(connect()) as db:
        existing = db.execute('SELECT id FROM users WHERE email=?', (email,)).fetchone()
        if existing:
            raise SystemExit('User already exists; not overwriting existing password.')
        db.execute('INSERT INTO users(name,email,password_hash) VALUES (?,?,?)',
                   (name, email, PASSWORD_HASHER.hash(password)))
        db.commit()
    print('Demo account created for:', email)


if __name__ == '__main__':
    main()
