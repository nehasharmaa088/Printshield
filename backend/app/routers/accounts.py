import hashlib
import hmac
import os
import re
import secrets
from datetime import datetime, timedelta
from threading import Lock
from time import monotonic

import requests
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from google.oauth2 import id_token
from google.auth.transport.requests import Request as GoogleRequest
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import get_workspace_db
from ..models import Account, AccountSession

router = APIRouter(prefix="/api/account", tags=["Optional accounts"])
_attempts = {}
_lock = Lock()


def throttle(key, limit=12, window=300):
    with _lock:
        now = monotonic()
        if len(_attempts) > 2000:
            for old in [k for k, (_, end) in _attempts.items() if end <= now]:
                del _attempts[old]
        count, end = _attempts.get(key, (0, now + window))
        if end <= now:
            count, end = 0, now + window
        if count >= limit:
            raise HTTPException(429, "Too many attempts. Try again later.")
        _attempts[key] = (count + 1, end)


def current_account(request: Request, db: Session = Depends(get_workspace_db)):
    token = request.cookies.get("ps_session", "")
    if not token:
        return None
    session = db.get(AccountSession, hashlib.sha256(token.encode()).hexdigest())
    return db.get(Account, session.account_id) if session and session.expires > datetime.utcnow() else None


def public(user):
    return {"id": user.id, "name": user.name, "email": user.email, "phone": user.phone,
            "provider": user.provider} if user else None


def session_response(user, request, response, db):
    token = secrets.token_urlsafe(32)
    db.query(AccountSession).filter(AccountSession.expires <= datetime.utcnow()).delete()
    previous = request.cookies.get("ps_session", "")
    if previous:
        db.query(AccountSession).filter_by(id=hashlib.sha256(previous.encode()).hexdigest()).delete()
    db.add(AccountSession(id=hashlib.sha256(token.encode()).hexdigest(), account_id=user.id,
                          expires=datetime.utcnow() + timedelta(days=7)))
    db.commit()
    response.set_cookie("ps_session", token, httponly=True, samesite="strict",
                        secure=request.url.scheme == "https", max_age=604800)
    return public(user)


def password_hash(value, salt):
    return hashlib.pbkdf2_hmac("sha256", value.encode(), bytes.fromhex(salt), 600000).hex()


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=8, max_length=256)
    name: str = Field(default="", max_length=80)


class GoogleLogin(BaseModel):
    credential: str = Field(max_length=8192)


class PhoneLogin(BaseModel):
    phone: str = Field(pattern=r"^\+[1-9][0-9]{7,14}$")
    code: str = Field(default="", pattern=r"^(|[0-9]{4,10})$")


def add_user(db, provider, subject, name, **fields):
    user = Account(id=secrets.token_hex(16), provider=provider, subject=provider + "/" + subject,
                   name=name, **fields)
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if provider == "email":
            raise HTTPException(409, "This email already has a password account.")
        return db.query(Account).filter_by(subject=provider + "/" + subject).one()
    return user


@router.get("")
def account(user=Depends(current_account)):
    return {"user": public(user), "googleClientId": os.getenv("PRINTSHIELD_GOOGLE_CLIENT_ID", ""),
            "phoneEnabled": all(os.getenv(k) for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VERIFY_SERVICE_SID"))}


@router.post("/email/{action}")
def email_login(action: str, data: Credentials, request: Request, response: Response, db=Depends(get_workspace_db)):
    throttle(("email", request.client.host))
    email = data.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(400, "Enter a valid email address.")
    if action == "register":
        salt = secrets.token_hex(16)
        user = add_user(db, "email", email, data.name.strip() or email.split("@")[0], email=email,
                        password=salt + "." + password_hash(data.password, salt))
    elif action == "login":
        user = db.query(Account).filter_by(subject="email/" + email).first()
        salt, expected = user.password.split(".") if user else ("00"*16, "")
        if not hmac.compare_digest(password_hash(data.password, salt), expected):
            raise HTTPException(401, "Check your email and password.")
    else:
        raise HTTPException(404)
    return session_response(user, request, response, db)


@router.post("/google")
def google_login(data: GoogleLogin, request: Request, response: Response, db=Depends(get_workspace_db)):
    client = os.getenv("PRINTSHIELD_GOOGLE_CLIENT_ID")
    if not client:
        raise HTTPException(503, "Google sign-in is not configured.")
    throttle(("google", request.client.host))
    try:
        claims = id_token.verify_oauth2_token(data.credential, GoogleRequest(), client)
        if not claims.get("email_verified"):
            raise ValueError()
    except ValueError:
        raise HTTPException(401, "Google could not verify this account.")
    user = db.query(Account).filter_by(subject="google/" + claims["sub"]).first()
    user = user or add_user(db, "google", claims["sub"], claims.get("name") or claims["email"], email=claims["email"])
    return session_response(user, request, response, db)


@router.post("/phone")
def phone_login(data: PhoneLogin, request: Request, response: Response, db=Depends(get_workspace_db)):
    sid, token, service = (os.getenv(k) for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VERIFY_SERVICE_SID"))
    if not all((sid, token, service)):
        raise HTTPException(503, "SMS sign-in is not configured.")
    throttle(("sms", request.client.host), 10)
    throttle(("phone", data.phone, bool(data.code)), 5, 600)
    endpoint = "VerificationCheck" if data.code else "Verifications"
    fields = {"To": data.phone, **({"Code": data.code} if data.code else {"Channel": "sms"})}
    try:
        result = requests.post(f"https://verify.twilio.com/v2/Services/{service}/{endpoint}",
                               data=fields, auth=(sid, token), timeout=10)
        if not result.ok:
            raise HTTPException(400, "SMS verification failed. Check the number or request a new code.")
        state = result.json()["status"]
    except requests.RequestException:
        raise HTTPException(503, "The SMS service is unavailable.")
    if not data.code:
        return {"sent": state == "pending"}
    if state != "approved":
        raise HTTPException(401, "Invalid or expired SMS code.")
    user = db.query(Account).filter_by(subject="phone/" + data.phone).first()
    user = user or add_user(db, "phone", data.phone, "Member · " + data.phone[-4:], phone=data.phone)
    return session_response(user, request, response, db)


@router.post("/logout")
def logout(request: Request, response: Response, db=Depends(get_workspace_db)):
    token = request.cookies.get("ps_session", "")
    db.query(AccountSession).filter_by(id=hashlib.sha256(token.encode()).hexdigest()).delete()
    db.commit()
    response.delete_cookie("ps_session")
    return {"signedOut": True}

