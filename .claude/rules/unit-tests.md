# Unit Tests

Do not write unit tests for functionality that is already covered by the standard library or third-party libraries. Unit tests that simply test the standard library or third-party libraries should be avoided. Unit tests that test completely trivial functionality should be avoided.

If a test fails, do not assume that the test needs to be updated. If there's any ambiguity or uncertainty, rather explain to the user why the test failed and to clarify the expected behaviour, before determining whether the test should be updated or not.
