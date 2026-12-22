Feature: Block commands — table

  Inserting a table drops a 2×2 GFM skeleton on its own block — in place on a
  blank line, otherwise pushed below the current line with a separating blank
  line — and selects the first header cell so you can name the column.

  Scenario: Insert a table on a blank line and select the first header
    Given the document:
      """
      ‸
      """
    When I "insert a table"
    Then the document is:
      """
      | ‸Header‸ | Header |
      | --- | --- |
      | Cell | Cell |
      """

  Scenario: Push the table below the current line with a blank separator
    Given the document:
      """
      Some prose‸
      """
    When I "insert a table"
    Then the document is:
      """
      Some prose

      | Header | Header |
      | --- | --- |
      | Cell | Cell |
      """

  Scenario: A table asked for on an empty bullet takes its place
    Given the document:
      """
      - alpha
      - ‸
      """
    When I "insert a table"
    Then the document is:
      """
      - alpha

      | ‸Header‸ | Header |
      | --- | --- |
      | Cell | Cell |
      """

  Scenario: A table asked for on an empty numbered item takes its place
    Given the document:
      """
      - alpha
      2. ‸
      """
    When I "insert a table"
    Then the document is:
      """
      - alpha

      | ‸Header‸ | Header |
      | --- | --- |
      | Cell | Cell |
      """

  Scenario: A table asked for on an empty task takes its place
    Given the document:
      """
      - alpha
      - [ ] ‸
      """
    When I "insert a table"
    Then the document is:
      """
      - alpha

      | ‸Header‸ | Header |
      | --- | --- |
      | Cell | Cell |
      """

  Scenario: A table on the empty line under a list stands clear of it
    Given the document:
      """
      - alpha
      ‸
      """
    When I "insert a table"
    Then the document is:
      """
      - alpha

      | ‸Header‸ | Header |
      | --- | --- |
      | Cell | Cell |
      """

  Scenario: A table on the empty line under a quote stands clear of it
    Given the document:
      """
      > said
      ‸
      """
    When I "insert a table"
    Then the document is:
      """
      > said

      | ‸Header‸ | Header |
      | --- | --- |
      | Cell | Cell |
      """

  Scenario: A table put before a line of text does not take it in as a row
    Given the document:
      """
      ‸
      after
      """
    When I "insert a table"
    Then the document is:
      """
      | ‸Header‸ | Header |
      | --- | --- |
      | Cell | Cell |

      after
      """

  Scenario: A table asked for inside a code block goes below the block
    Given the document:
      """
      ```
      co‸de
      ```
      """
    When I "insert a table"
    Then the document is:
      """
      ```
      code
      ```

      | ‸Header‸ | Header |
      | --- | --- |
      | Cell | Cell |
      """

  Scenario: A table asked for on the only, empty list item leaves no blank line
    Given the document:
      """
      - ‸
      """
    When I "insert a table"
    Then the document is:
      """
      | ‸Header‸ | Header |
      | --- | --- |
      | Cell | Cell |
      """

  Scenario: The blank line the caret is on separates the table
    Given the document:
      """
      Some prose
      ‸
      """
    When I "insert a table"
    Then the document is:
      """
      Some prose

      | Header | Header |
      | --- | --- |
      | Cell | Cell |
      """
