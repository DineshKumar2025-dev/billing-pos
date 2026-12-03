from pages.materials import canonical_unit, from_base, to_base


def test_weight_and_volume_conversion():
    assert canonical_unit("Gram") == "g"
    assert canonical_unit("KG") == "kg"
    assert to_base(0.5, "kg") == ("weight", 500)
    assert from_base(1000, "kg") == 1
    assert to_base(2, "Liter") == ("volume", 2000)
    assert from_base(250, "l") == 0.25
    assert to_base(500, "g")[1] * 2 == to_base(1, "kg")[1]


if __name__ == "__main__":
    test_weight_and_volume_conversion()
    print("unit-ok")
