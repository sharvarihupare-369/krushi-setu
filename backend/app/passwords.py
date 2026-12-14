import bcrypt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=12)).decode()


def verify_password(encoded: str, password: str) -> bool:
    # Only pre-existing accounts may still carry Argon2 hashes.
    if encoded.startswith("$argon2"):
        try:
            return PasswordHasher().verify(encoded, password)
        except (VerificationError, ValueError):
            return False
    if len(password.encode()) > 72:
        return False
    return bcrypt.checkpw(password.encode(), encoded.encode())
