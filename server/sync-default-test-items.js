const fs = require('fs')
const path = require('path')

const TARGET = path.join(__dirname, 'DefaultTestItems.json')
const SOURCE_CANDIDATES = [
  path.resolve(__dirname, '../../../Profiles/DefaultTestItems.json'),
  path.resolve(__dirname, '../Profiles/DefaultTestItems.json')
]

function syncDefaultTestItems() {
  const source = SOURCE_CANDIDATES.find((file) => fs.existsSync(file))
  if (source) {
    fs.copyFileSync(source, TARGET)
  }
  return TARGET
}

module.exports = { syncDefaultTestItems, SOURCE: SOURCE_CANDIDATES[0], TARGET }
