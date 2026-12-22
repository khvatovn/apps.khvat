const fs = require("fs");
const path = require("path");

const PACKAGE = "phosphor-react-native";
const ICONS_DIR = path.dirname(
  require.resolve(`${PACKAGE}/src/icons/Acorn`, { paths: [process.cwd()] }),
);

const iconFile = (name) => {
  const file = name.replace(/Icon$/, "");
  return fs.existsSync(path.join(ICONS_DIR, `${file}.tsx`)) ? file : null;
};

module.exports = ({ types: t }) => ({
  name: "phosphor-icons",
  visitor: {
    ImportDeclaration(declaration) {
      const { node } = declaration;
      if (node.source.value !== PACKAGE || node.importKind === "type") return;

      const rest = [];
      const direct = [];

      for (const specifier of node.specifiers) {
        const file =
          t.isImportSpecifier(specifier) &&
          specifier.importKind !== "type" &&
          iconFile(specifier.imported.name);

        if (file) {
          direct.push(
            t.importDeclaration([specifier], t.stringLiteral(`${PACKAGE}/src/icons/${file}`)),
          );
        } else {
          rest.push(specifier);
        }
      }

      if (!direct.length) return;
      if (rest.length) direct.push(t.importDeclaration(rest, node.source));

      declaration.replaceWithMultiple(direct);
    },
  },
});
