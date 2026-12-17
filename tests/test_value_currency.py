"""Run: python -m pytest tests/test_value_currency.py
Local re-test 17 Dec: the Summary of a Contracts Finder tender (value sent as a bare 2158665) said "EUR 2,158,665"."""
from tender_app.value_currency import currency_for, fix_currency, value_with_currency


def test_bare_number_gets_the_portal_currency():
    assert value_with_currency("2158665", "contracts_finder") == "2158665 GBP"
    assert value_with_currency("250,000", "etenders_ie") == "250,000 EUR"
    assert value_with_currency("2158665 GBP", "contracts_finder") == "2158665 GBP"
    assert value_with_currency("£1m - £2m", "procontract") == "£1m - £2m"
    assert value_with_currency("2158665", "custom") == "2158665"
    assert value_with_currency("", "contracts_finder") == ""


def test_wrong_currency_in_the_ai_text_is_corrected():
    assert fix_currency("EUR 2,158,665", "contracts_finder") == "GBP 2,158,665"
    assert fix_currency("€2,158,665 excluding VAT", "find_tender") == "£2,158,665 excluding VAT"
    assert fix_currency("£250,000", "etenders_ie") == "€250,000"


def test_right_or_unclear_currency_is_left_alone():
    assert fix_currency("£4,200,000", "contracts_finder") == "£4,200,000"
    assert fix_currency("GBP 120,000 (about EUR 140,000)", "contracts_finder") == "GBP 120,000 (about EUR 140,000)"
    assert fix_currency("EUR 100 or USD 110", "contracts_finder") == "EUR 100 or USD 110"
    assert fix_currency("Not specified", "contracts_finder") == "Not specified"
    assert fix_currency("EUR 5,000", "custom") == "EUR 5,000"
    assert fix_currency(None, "contracts_finder") is None
    assert currency_for("sam_gov") == "USD"
