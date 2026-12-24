from fastapi import APIRouter

from app.routers.dependencies import Session, Token
from app.schemas.account import LoginOut, SignIn, SignUp
from app.services import accounts

router = APIRouter(prefix="/auth", tags=["accounts"])


@router.post("/sign-up", status_code=201, response_model=LoginOut)
async def sign_up(data: SignUp, session: Session):
    return await accounts.sign_up(session, data)


@router.post("/sign-in", response_model=LoginOut)
async def sign_in(data: SignIn, session: Session):
    return await accounts.sign_in(session, data)


@router.post("/sign-out", status_code=204)
async def sign_out(token: Token, session: Session):
    await accounts.sign_out(session, token)
