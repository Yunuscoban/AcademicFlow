function isVisibleText(value) {
  return typeof value === 'string' && value.isWellFormed()
    && /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{C}\p{M}\u2800]/u.test(value);
}

module.exports = { isVisibleText };
