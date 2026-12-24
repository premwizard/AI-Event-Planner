from app.core.passwords import hash_password, password_matches


async def test_only_the_right_password_matches():
    saved = await hash_password("pässword one")
    assert await password_matches("pässword one", saved)
    assert not await password_matches("password one", saved)


async def test_equal_passwords_have_different_hashes():
    assert await hash_password("same") != await hash_password("same")
